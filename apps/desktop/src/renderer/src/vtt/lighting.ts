import {
  blockersFrom,
  globallyLit,
  pointInPolygon,
  toPixels,
  visibilityPolygon,
  type LightData,
  type Point,
  type SceneWall,
  type VttScene,
} from '@share/shared/vtt'
import {
  Container,
  FillGradient,
  Graphics,
  RenderTexture,
  Sprite,
  Texture,
  type Renderer,
} from 'pixi.js'

/**
 * Light, darkness, sight and the explored fog of a scene, drawn on the GPU
 * into textures a fraction of the map's size:
 *
 * - darkness: the scene's darkness level (always shown, easing to a new
 *   level instead of jumping) with holes where lights reach (a light is
 *   cut by the walls that block light), fading from full light to half light
 *   and out to nothing as softly as its attenuation says; lights with
 *   negative luminosity darken instead. Colored lights tint what they reach;
 * - sight (players, when the scene uses token vision): what their tokens see
 *   past the walls (within their field of view), where it is lit or within
 *   their vision range, which also lifts the darkness (grey in darkvision);
 * - fog: black where nothing was ever seen, dimmed where it was, clear where
 *   it is seen now. What was seen is kept (and saved) per person.
 */

export type LightSource = Pick<
  LightData,
  | 'bright'
  | 'dim'
  | 'color'
  | 'intensity'
  | 'luminosity'
  | 'attenuation'
  | 'angle'
  | 'direction'
  | 'animation'
  | 'speed'
  | 'strength'
  | 'walls'
> & { id: string; origin: Point }

export interface VisionSource {
  origin: Point
  /** Sees without light up to here, in pixels (0: needs light). */
  range: number
  /** Field of view (degrees) and where the token faces (degrees, 0: east). */
  angle: number
  direction: number
  mode: 'basic' | 'darkvision'
}

/** A light reaching as far as walls let it. */
interface LitArea {
  source: LightSource
  /** Where it reaches (out to its dim radius), relative to the map. */
  poly: Point[]
  /** Its dim and bright radii, in pixels. */
  dimPx: number
  brightPx: number
}

/** How much of a light's strength reaches each part of it (0 at the middle, 1 at its edge). */
function falloff(bright: number, attenuation: number): (r: number) => number {
  const w = attenuation * 0.5
  const edge = 1 - w
  const hard = (r: number) => (r <= bright ? 1 : r <= edge ? 0.5 : 0)
  if (w <= 0) return hard
  // The hard steps (full, half, none) blurred over the attenuation's width.
  return (r) => {
    let sum = 0
    const n = 16
    for (let i = 0; i < n; i++) sum += hard(r - w + (2 * w * (i + 0.5)) / n)
    return sum / n
  }
}

/** A radial fill centered on (0, 0): `alpha` scaled by the falloff, out to `radius`. */
function radialFill(
  radius: number,
  profile: (r: number) => number,
  color: string,
  alpha: number,
): FillGradient {
  const stops: { offset: number; color: string }[] = []
  const rgb = color.slice(1)
  const n = 24
  for (let i = 0; i <= n; i++) {
    const r = i / n
    const a = Math.round(Math.max(0, Math.min(1, profile(r) * alpha)) * 255)
    stops.push({ offset: r, color: `#${rgb}${a.toString(16).padStart(2, '0')}` })
  }
  return new FillGradient({
    type: 'radial',
    center: { x: 0, y: 0 },
    innerRadius: 0,
    outerCenter: { x: 0, y: 0 },
    outerRadius: Math.max(1, radius),
    colorStops: stops,
    textureSpace: 'global',
    textureSize: 256,
  })
}

/** Flickering, between about 0 and 1, for a light's animation. */
function animate(l: LightSource, time: number): number {
  const t = (time / 1000) * (l.speed / 5)
  const k = l.strength / 5
  const seed = l.origin.x * 0.13 + l.origin.y * 0.07
  switch (l.animation) {
    case 'torch': {
      const n = Math.sin(t * 7.3 + seed) * 0.6 + Math.sin(t * 13.1 + seed * 1.7) * 0.4
      return 1 - 0.12 * k * (0.5 + 0.5 * n)
    }
    case 'pulse':
      return 1 - 0.25 * k * (0.5 + 0.5 * Math.sin(t * 2.2 + seed))
    case 'flicker': {
      // A failing lamp: now and then it goes out for a moment.
      const step = Math.floor(t * 6)
      const h = Math.abs(Math.sin(step * 12.9898 + seed) * 43758.5453) % 1
      return h < 0.05 * k ? 0.15 : 1
    }
    default:
      return 1
  }
}

/** The fog textures stay under this many pixels a side. */
const FOG_MAX_SIDE = 2048
const EXPLORED_DIM = 0.55

export class Lighting {
  readonly root = new Container()
  private darknessSprite = new Sprite(Texture.EMPTY)
  private tintSprite = new Sprite(Texture.EMPTY)
  private fogSprite = new Sprite(Texture.EMPTY)
  private darknessRT: RenderTexture | null = null
  private tintRT: RenderTexture | null = null
  private visibleRT: RenderTexture | null = null
  private exploredRT: RenderTexture | null = null
  private fogRT: RenderTexture | null = null
  private scale = 1
  private scene: VttScene | null = null
  private lit: LitArea[] = []
  /** Sight polygons of the viewer's tokens (null: no sight limits). */
  private sight: { poly: Point[]; range: Point[] | null; mode: VisionSource['mode'] }[] | null =
    null
  private exploredDirty = false
  private animated = false
  /** The darkness on screen, easing toward the scene's (null: not drawn yet). */
  private shownDarkness: number | null = null
  private targetDarkness = 0
  private lastRender = 0

  constructor(private readonly renderer: Renderer) {
    this.tintSprite.blendMode = 'add'
    this.root.addChild(this.tintSprite, this.darknessSprite, this.fogSprite)
    this.root.eventMode = 'none'
  }

  /** A new scene: new textures sized for it. */
  setScene(scene: VttScene) {
    if (this.scene?.id !== scene.id) this.shownDarkness = null
    const sameSize =
      this.scene && this.scene.width === scene.width && this.scene.height === scene.height
    this.scene = scene
    if (sameSize && this.darknessRT) return
    this.disposeTextures()
    this.scale = Math.min(1, FOG_MAX_SIDE / Math.max(scene.width, scene.height))
    const w = Math.max(1, Math.round(scene.width * this.scale))
    const h = Math.max(1, Math.round(scene.height * this.scale))
    const make = () => RenderTexture.create({ width: w, height: h })
    this.darknessRT = make()
    this.tintRT = make()
    this.visibleRT = make()
    this.exploredRT = make()
    this.fogRT = make()
    for (const [sprite, rt] of [
      [this.darknessSprite, this.darknessRT],
      [this.tintSprite, this.tintRT],
      [this.fogSprite, this.fogRT],
    ] as const) {
      sprite.texture = rt
      sprite.width = scene.width
      sprite.height = scene.height
    }
  }

  /** Where every light reaches, past the walls that stop light. */
  setLights(lights: LightSource[], walls: readonly SceneWall[]) {
    const scene = this.scene
    if (!scene) return
    const unit = toPixels(1, scene.grid)
    this.lit = lights
      .filter((l) => (l.dim > 0 || l.bright > 0) && l.luminosity !== 0)
      .map((source) => {
        const cone =
          source.angle < 360 ? { angle: source.angle, direction: source.direction } : undefined
        const dimPx = toPixels(Math.max(source.dim, source.bright), scene.grid)
        const brightPx = toPixels(source.bright, scene.grid)
        const blockers = source.walls ? blockersFrom(walls, 'light', source.origin, unit) : []
        const poly = visibilityPolygon(source.origin, blockers, dimPx, scene, cone)
        return { source, poly, dimPx, brightPx }
      })
    this.animated = this.lit.some((l) => l.source.animation !== 'none')
  }

  /**
   * What the viewer's tokens see past the walls that stop sight (null: the
   * viewer sees everything, like the Mestre or a scene without token vision).
   */
  setSight(sources: VisionSource[] | null, walls: readonly SceneWall[]) {
    const scene = this.scene
    if (!scene || !sources) {
      this.sight = null
      return
    }
    const unit = toPixels(1, scene.grid)
    const far = Math.hypot(scene.width, scene.height)
    this.sight = sources.map((s) => {
      const blockers = blockersFrom(walls, 'sight', s.origin, unit)
      const cone = s.angle < 360 ? { angle: s.angle, direction: s.direction } : undefined
      return {
        poly: visibilityPolygon(s.origin, blockers, far, scene, cone),
        range: s.range > 0 ? visibilityPolygon(s.origin, blockers, s.range, scene, cone) : null,
        mode: s.mode,
      }
    })
  }

  /** Whether a point is seen by the viewer now (always, without sight limits). */
  sees(p: Point): boolean {
    if (!this.sight || !this.scene) return true
    const lit =
      this.isGloballyLit() ||
      this.lit.some((l) => l.source.luminosity > 0 && pointInPolygon(p, l.poly))
    return this.sight.some(
      (s) => pointInPolygon(p, s.poly) && (lit || (s.range !== null && pointInPolygon(p, s.range))),
    )
  }

  private isGloballyLit() {
    return !!this.scene && globallyLit(this.scene.settings)
  }

  /** Gradients are costly to make: the same light shape reuses one. */
  private gradients = new Map<string, FillGradient>()

  private gradient(key: string, make: () => FillGradient): FillGradient {
    let g = this.gradients.get(key)
    if (!g) {
      if (this.gradients.size > 96) this.clearGradients()
      g = make()
      this.gradients.set(key, g)
    }
    return g
  }

  private clearGradients() {
    for (const g of this.gradients.values()) g.destroy()
    this.gradients.clear()
  }

  /** A light's shape filled with a radial fill, drawn at the scale of the textures. */
  private lightShape(l: LitArea, fill: FillGradient): Graphics {
    const s = this.scale
    const o = l.source.origin
    const g = new Graphics()
    g.poly(l.poly.flatMap((p) => [(p.x - o.x) * s, (p.y - o.y) * s])).fill(fill)
    g.position.set(o.x * s, o.y * s)
    return g
  }

  /** Draws everything again (call after changes, and every frame for animated lights). */
  render(gm: boolean, time = performance.now()) {
    const scene = this.scene
    if (!scene || !this.darknessRT) return
    const s = this.scale
    const poly = (g: Graphics, points: Point[]) => g.poly(points.flatMap((p) => [p.x * s, p.y * s]))
    const shape = (l: LitArea) => {
      const { bright, attenuation } = l.source
      const ratio = l.dimPx > 0 ? Math.min(1, l.brightPx / l.dimPx) : 1
      return {
        key: `${Math.round(l.dimPx * s)}:${ratio.toFixed(3)}:${attenuation.toFixed(2)}`,
        profile: () => falloff(bright > 0 ? ratio : 0, attenuation),
      }
    }

    // Darkness, with the lights cut out (full light, then half) and dark lights added.
    // Like Foundry's darkness level: it deepens fast and nearly blacks out the
    // map at full darkness (the Mestre sees it a bit lighter, to keep working).
    const target = Math.pow(scene.settings.darkness, 0.75) * (gm ? 0.88 : 0.95)
    this.targetDarkness = target
    const step = Math.min(0.1, (time - this.lastRender) / 1000) * 1.25
    this.lastRender = time
    const shown = this.shownDarkness ?? target
    this.shownDarkness =
      Math.abs(target - shown) <= step ? target : shown + Math.sign(target - shown) * step
    const darkness = this.shownDarkness
    const dark = new Container()
    const base = new Graphics().rect(0, 0, this.darknessRT.width, this.darknessRT.height)
    base.fill({ color: 0x05030a, alpha: darkness })
    dark.addChild(base)
    for (const l of this.lit) {
      const lum = l.source.luminosity
      if (lum > 0 && darkness <= 0) continue
      const { key, profile } = shape(l)
      // Luminosity 0.5 lights fully; less, only partly.
      const strength = lum > 0 ? Math.min(1, lum * 2) : Math.min(1, -lum) * (gm ? 0.88 : 0.95)
      const fill = this.gradient(`${lum > 0 ? 'l' : 'd'}:${key}:${strength.toFixed(2)}`, () =>
        radialFill(l.dimPx * s, profile(), lum > 0 ? '#ffffff' : '#05030a', strength),
      )
      const g = this.lightShape(l, fill)
      if (lum > 0) g.blendMode = 'erase'
      g.alpha = animate(l.source, time)
      dark.addChild(g)
    }
    // Within a token's vision range the dark lifts (to half light), greyer in darkvision.
    if (darkness > 0) {
      for (const sight of this.sight ?? []) {
        if (!sight.range) continue
        const lift = poly(new Graphics(), sight.range).fill({ color: 0xffffff, alpha: 0.6 })
        lift.blendMode = 'erase'
        dark.addChild(lift)
        if (sight.mode === 'darkvision') {
          dark.addChild(poly(new Graphics(), sight.range).fill({ color: 0x7d838c, alpha: 0.22 }))
        }
      }
    }
    this.renderer.render({ container: dark, target: this.darknessRT, clear: true })
    dark.destroy({ children: true })

    // Colored light tints what it reaches; very luminous light also glows.
    const tint = new Container()
    for (const l of this.lit) {
      const { intensity, color, luminosity } = l.source
      if (luminosity <= 0) continue
      const { key, profile } = shape(l)
      const f = animate(l.source, time)
      if (intensity > 0) {
        const alpha = intensity * 0.35
        const fill = this.gradient(`t:${key}:${color}:${alpha.toFixed(2)}`, () =>
          radialFill(l.dimPx * s, profile(), color, alpha),
        )
        const g = this.lightShape(l, fill)
        g.alpha = f
        tint.addChild(g)
      }
      if (luminosity > 0.5) {
        const alpha = (luminosity - 0.5) * 0.5
        const fill = this.gradient(`g:${key}:${alpha.toFixed(2)}`, () =>
          radialFill(l.dimPx * s, profile(), '#ffffff', alpha),
        )
        const g = this.lightShape(l, fill)
        g.alpha = f
        tint.addChild(g)
      }
    }
    this.renderer.render({ container: tint, target: this.tintRT!, clear: true })
    tint.destroy({ children: true })

    // Fog: only for viewers with sight limits.
    this.fogSprite.visible = !!this.sight
    if (!this.sight) return
    const visible = new Container()
    for (const sight of this.sight) {
      const area = new Container()
      const mask = poly(new Graphics(), sight.poly).fill({ color: 0xffffff })
      area.addChild(mask)
      area.mask = mask
      if (this.isGloballyLit()) {
        area.addChild(
          new Graphics()
            .rect(0, 0, this.visibleRT!.width, this.visibleRT!.height)
            .fill({ color: 0xffffff }),
        )
      } else {
        for (const l of this.lit) {
          if (l.source.luminosity > 0)
            area.addChild(poly(new Graphics(), l.poly).fill({ color: 0xffffff }))
        }
        if (sight.range) area.addChild(poly(new Graphics(), sight.range).fill({ color: 0xffffff }))
      }
      visible.addChild(area)
    }
    this.renderer.render({ container: visible, target: this.visibleRT!, clear: true })
    visible.destroy({ children: true })

    // What is seen now joins what was explored.
    if (scene.settings.fog) {
      const add = new Sprite(this.visibleRT!)
      this.renderer.render({ container: add, target: this.exploredRT!, clear: false })
      add.destroy()
      this.exploredDirty = true
    }

    const fog = new Container()
    fog.addChild(
      new Graphics().rect(0, 0, this.fogRT!.width, this.fogRT!.height).fill({ color: 0x000000 }),
    )
    if (scene.settings.fog) {
      const explored = new Sprite(this.exploredRT!)
      explored.blendMode = 'erase'
      explored.alpha = EXPLORED_DIM
      fog.addChild(explored)
    }
    const seen = new Sprite(this.visibleRT!)
    seen.blendMode = 'erase'
    fog.addChild(seen)
    this.renderer.render({ container: fog, target: this.fogRT!, clear: true })
    fog.destroy({ children: false })
    seen.destroy()
  }

  /** Lights flicker: the board calls render each frame while this is true. */
  get hasAnimation() {
    return this.animated || this.shownDarkness !== this.targetDarkness
  }

  /** The explored fog as a PNG, when it changed since last asked. */
  takeExplored(): string | null {
    if (!this.exploredDirty || !this.exploredRT) return null
    this.exploredDirty = false
    const canvas = this.renderer.extract.canvas({ target: this.exploredRT }) as HTMLCanvasElement
    return canvas.toDataURL('image/png')
  }

  /** Puts back what was explored before (a saved PNG). */
  async loadExplored(dataUrl: string) {
    if (!this.exploredRT) return
    const image = new Image()
    image.src = dataUrl
    await image.decode()
    const sprite = new Sprite(Texture.from(image))
    sprite.width = this.exploredRT.width
    sprite.height = this.exploredRT.height
    this.renderer.render({ container: sprite, target: this.exploredRT, clear: false })
    sprite.destroy({ texture: true, textureSource: true })
  }

  clearExplored() {
    if (!this.exploredRT) return
    this.renderer.render({ container: new Container(), target: this.exploredRT, clear: true })
    this.exploredDirty = false
  }

  private disposeTextures() {
    for (const rt of [this.darknessRT, this.tintRT, this.visibleRT, this.exploredRT, this.fogRT]) {
      rt?.destroy(true)
    }
    this.darknessRT = this.tintRT = this.visibleRT = this.exploredRT = this.fogRT = null
  }

  destroy() {
    this.disposeTextures()
    this.clearGradients()
    this.root.destroy({ children: true })
  }
}
