import {
  cellCenter,
  formatDistance,
  lightDataSchema,
  measurePath,
  toPixels,
  wallsOf,
  snapToken,
  templateCells,
  templateShape,
  type DrawingData,
  type DrawingShape,
  type LightData,
  type Point,
  type TemplateData,
  type TemplateShape,
  type VttGrid,
  type VttItem,
  type VttScene,
  type WallData,
} from '@share/shared/vtt'
// The app's CSP forbids eval; this makes pixi build its shaders without it.
import 'pixi.js/unsafe-eval'
import {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  type FederatedPointerEvent,
  type Rectangle,
  type Texture,
} from 'pixi.js'
import { Lighting, type LightSource, type VisionSource } from './lighting'
import { DEFAULT_RIM_COLOR, drawRim, rimWidth } from './token-rim'

/**
 * The board, drawn with pixi: the map (image or video), the grid, areas,
 * drawings and tokens, with a camera (scroll to zoom, right or middle button
 * or Space to pan) and the tools: select and move (snapping; Shift drops
 * free), ruler, drawing, areas of effect and ping. It knows nothing of the
 * server: it shows what it is given and reports what the user did.
 */

export interface DrawStyle {
  stroke: string
  strokeWidth: number
  fill: string | null
  fillAlpha: number
  fontSize: number
}

export type VttTool =
  | { kind: 'select' }
  | { kind: 'ruler' }
  | { kind: 'draw'; shape: DrawingShape; style: DrawStyle }
  | { kind: 'template'; shape: TemplateShape; color: string; angle: number; width: number }
  | { kind: 'ping' }
  /** The Mestre draws walls (chained by clicks), and drags their ends. */
  | { kind: 'walls'; preset: WallPreset }
  /** The Mestre places and moves lights. */
  | { kind: 'lights' }

/** Someone else's token on its way (their drag) or turning (where it faces). */
export interface EngineGhost {
  x?: number
  y?: number
  r?: number
}

/** What a new wall is: wall, window, terrain, door… (everything but where it is). */
export type WallPreset = Omit<WallData, 'c' | 'state'>

export type CreatedItem =
  | { kind: 'drawing'; data: DrawingData }
  | { kind: 'template'; data: TemplateData }
  | { kind: 'wall'; data: WallData }
  | { kind: 'light'; data: LightData }

export interface EngineEvents {
  /** Items dropped at new places (tokens already snapped). */
  /** Items dropped somewhere new (`force`: Ctrl held, the Mestre passes walls). */
  onMove: (moves: { id: string; x: number; y: number }[], force: boolean) => void
  /** A dragged token is here now (to show the others). */
  onDragTick: (id: string, x: number, y: number) => void
  onSelect: (ids: string[]) => void
  /** Right click: on an item (id) or on the map (null). */
  onContext: (id: string | null, clientX: number, clientY: number) => void
  /** A drawing or area finished with the tools. */
  onCreate: (item: CreatedItem) => void
  /** Existing items changed in place (wall ends dragged, a light moved). */
  onUpdate: (updates: { id: string; data: WallData | LightData }[]) => void
  /** A door's icon clicked. */
  onDoor: (id: string) => void
  /** What the viewer has explored changed: a PNG over the whole map. */
  onExplored: (image: string) => void
  /** The text tool clicked here: ask for the text. */
  onText: (at: Point, clientX: number, clientY: number) => void
  /** The user's own ruler changed (null: done), to show the others. */
  onRuler: (points: Point[] | null) => void
  /** A ping here; `pull` asks to move everyone's view (Shift). */
  onPing: (x: number, y: number, pull: boolean) => void
  canDrag: (item: VttItem) => boolean
  /** A selected token turned toward the cursor (degrees), shown already. */
  onFace: (id: string, rotation: number) => void
}

type TokenItem = Extract<VttItem, { kind: 'token' }>
type ShapeItem = Extract<VttItem, { kind: 'drawing' | 'template' }>

interface TokenView {
  kind: 'token'
  root: Container
  /** What turns with the token: its image and rim. */
  body: Container
  sprite: Sprite | null
  /** Behind the image. */
  face: Graphics
  /** Cuts the image round, inside the rim. */
  cut: Graphics
  rim: Graphics
  /** What the body was last drawn from: turning alone does not draw it again. */
  drawn: string
  ring: Graphics
  bar: Graphics
  label: Text
  item: TokenItem
  /** Where it is drawn (slides toward the item's place). */
  shown: Point
  assetId: string | null
}

interface ShapeView {
  kind: 'shape'
  root: Container
  body: Graphics
  ring: Graphics
  text: Text | null
  item: ShapeItem
  shown: Point
}

type ItemView = TokenView | ShapeView
type WallItem = Extract<VttItem, { kind: 'wall' }>
type LightItem = Extract<VttItem, { kind: 'light' }>

const MIN_ZOOM = 0.05
const MAX_ZOOM = 5
const SLIDE = 0.25
const DRAG_TICK_MS = 50
const RULER_TICK_MS = 80
const LONG_PRESS_MS = 550
const DOUBLE_CLICK_MS = 350
const PING_MS = 1600
const ACCENT = 0xe0a43a

export class VttEngine {
  private app = new Application()
  private world = new Container()
  private mapLayer = new Container()
  private gridLayer = new Graphics()
  private templateLayer = new Container()
  private drawingLayer = new Container()
  private tokenLayer = new Container()
  private rulerLayer = new Container()
  private pingLayer = new Container()
  private overlay = new Graphics()
  private wallLayer = new Graphics()
  private doorLayer = new Container()
  private lightIconLayer = new Container()
  private lighting: Lighting | null = null
  private walls = new Map<string, WallItem>()
  private lights = new Map<string, LightItem>()
  private viewer: { userId: string; gm: boolean; viewAs: string | null } = {
    userId: '',
    gm: false,
    viewAs: null,
  }
  /** Walls, lights or sight changed: polygons are worked out again next frame. */
  private lightingDirty = true
  private lastLightingFrame = 0
  private exploredTimer: ReturnType<typeof setInterval> | null = null
  /** The last point of the chain of walls being drawn. */
  private wallChain: Point | null = null
  private mapSprite: Sprite | null = null
  private views = new Map<string, ItemView>()
  private scene: VttScene | null = null
  private selection = new Set<string>()
  private ghosts: Record<string, EngineGhost> = {}
  /** Tokens this viewer turned toward the cursor, until their rotation is saved. */
  private facing = new Map<string, { r: number; at: number }>()
  private bars = new Map<string, { value: number; max: number; color?: string }>()
  private remoteRulers: Record<string, { points: Point[]; color: string }> = {}
  private tool: VttTool = { kind: 'select' }
  private ready = false
  private destroyed = false
  private spaceDown = false
  private altDown = false
  /** The whole map is framed and the user has not moved the camera since. */
  private fitted = false
  private size = { width: 0, height: 0 }
  private observer = new ResizeObserver(() => this.onResize())
  private lastClick = { at: 0, x: 0, y: 0 }
  private longPress: ReturnType<typeof setTimeout> | null = null
  /** The ruler being measured by this user (with the pointer as its last point). */
  private ruler: {
    points: Point[]
    cursor: Point | null
    lastTick: number
    dragging: boolean
  } | null = null
  /** A polygon being drawn, point by point. */
  private polygon: Point[] | null = null
  private gesture:
    | { kind: 'pan'; startX: number; startY: number; camX: number; camY: number; moved: boolean }
    | { kind: 'box'; x0: number; y0: number; x1: number; y1: number; additive: boolean }
    | {
        kind: 'drag'
        startX: number
        startY: number
        origins: Map<string, Point>
        moved: boolean
        lastTick: number
        lead: string
      }
    | { kind: 'context'; id: string | null; startX: number; startY: number; moved: boolean }
    | { kind: 'free'; points: Point[] }
    | {
        kind: 'box-shape'
        shape: 'rect' | 'ellipse'
        x0: number
        y0: number
        x1: number
        y1: number
      }
    | { kind: 'template'; origin: Point; end: Point }
    | { kind: 'press'; at: Point; startX: number; startY: number }
    | { kind: 'wall-end'; from: Point; to: Point; ids: { id: string; ends: (0 | 1)[] }[] }
    | { kind: 'light'; id: string; startX: number; startY: number; origin: Point; moved: boolean }
    | null = null

  constructor(
    private readonly host: HTMLElement,
    private readonly events: EngineEvents,
    private readonly textureOf: (assetId: string) => Texture | null,
  ) {}

  async init(): Promise<void> {
    await this.app.init({
      resizeTo: this.host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      background: '#14100c',
      preference: 'webgl',
    })
    if (this.destroyed) {
      this.app.destroy(true)
      return
    }
    this.host.appendChild(this.app.canvas)
    this.app.canvas.style.display = 'block'
    this.tokenLayer.sortableChildren = true
    this.lighting = new Lighting(this.app.renderer)
    if (this.scene) this.lighting.setScene(this.scene)
    this.world.addChild(
      this.mapLayer,
      this.gridLayer,
      this.templateLayer,
      this.drawingLayer,
      this.tokenLayer,
      this.lighting.root,
      this.doorLayer,
      this.wallLayer,
      this.lightIconLayer,
      this.rulerLayer,
      this.pingLayer,
      this.overlay,
    )
    this.app.stage.addChild(this.world)
    this.app.stage.eventMode = 'static'
    this.app.stage.hitArea = this.app.screen
    this.app.stage.on('pointerdown', (e) => this.onStageDown(e))
    this.app.stage.on('globalpointermove', (e) => this.onMove(e))
    this.app.stage.on('pointerup', (e) => this.onUp(e))
    this.app.stage.on('pointerupoutside', (e) => this.onUp(e))
    this.app.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKey)
    window.addEventListener('pointerdown', this.onOutside, true)
    window.addEventListener('blur', this.releaseTokens)
    this.app.ticker.add(() => this.frame())
    // What was explored is saved now and then (the board sends it to the server).
    this.exploredTimer = setInterval(() => {
      const image = this.lighting?.takeExplored()
      if (image) this.events.onExplored(image)
    }, 8000)
    this.ready = true
    this.size = { width: this.app.screen.width, height: this.app.screen.height }
    // The felt changes size with the window and with panels opening beside it.
    this.observer.observe(this.host)
    this.applyCursor()
    if (this.scene) this.layoutScene()
  }

  destroy() {
    this.destroyed = true
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKey)
    window.removeEventListener('pointerdown', this.onOutside, true)
    window.removeEventListener('blur', this.releaseTokens)
    this.observer.disconnect()
    if (this.longPress) clearTimeout(this.longPress)
    if (this.exploredTimer) clearInterval(this.exploredTimer)
    if (this.ready) {
      const image = this.lighting?.takeExplored()
      if (image) this.events.onExplored(image)
      this.lighting?.destroy()
      this.saveCamera()
      this.app.canvas.removeEventListener('wheel', this.onWheel)
      // Textures are shared through the cache: leave them alive.
      this.app.destroy(true, { children: true, texture: false, textureSource: false })
    }
  }

  // ── Tools ────────────────────────────────────────────────────────────────

  setTool(tool: VttTool) {
    const changedKind = tool.kind !== this.tool.kind
    this.tool = tool
    if (changedKind) this.cancelTool()
    this.applyCursor()
  }

  /** Drops whatever a tool was in the middle of (Esc, or another tool). */
  private cancelTool() {
    if (this.ruler) this.endRuler()
    this.polygon = null
    this.wallChain = null
    if (this.gesture && this.gesture.kind !== 'pan') this.gesture = null
    this.overlay.clear()
  }

  private applyCursor() {
    if (!this.ready) return
    this.app.canvas.style.cursor = this.tool.kind === 'select' ? 'default' : 'crosshair'
    // Walls and light icons show while their tool is in hand.
    this.wallLayer.visible = this.tool.kind === 'walls'
    this.lightIconLayer.visible = this.tool.kind === 'lights'
    this.drawWalls()
    this.drawLightIcons()
  }

  /** Who is looking: the Mestre sees all (or through one token's eyes); players through theirs. */
  setViewer(viewer: { userId: string; gm: boolean; viewAs: string | null }) {
    this.viewer = viewer
    this.lightingDirty = true
  }

  // ── Scene ────────────────────────────────────────────────────────────────

  setScene(scene: VttScene, map: Texture | null) {
    const changed = this.scene?.id !== scene.id
    if (changed && this.scene) this.saveCamera()
    this.scene = scene
    this.lighting?.setScene(scene)
    this.lightingDirty = true
    if (this.mapSprite?.texture !== map) {
      this.mapSprite?.destroy()
      this.mapSprite = null
      if (map) {
        this.mapSprite = new Sprite(map)
        this.mapLayer.addChild(this.mapSprite)
      }
    }
    if (!this.ready) return
    this.layoutScene()
    if (changed && !this.restoreCamera()) this.fit()
  }

  private layoutScene() {
    const scene = this.scene!
    this.app.renderer.background.color = scene.settings.background
    if (this.mapSprite) {
      this.mapSprite.width = scene.width
      this.mapSprite.height = scene.height
    }
    this.drawGrid(scene.grid)
    for (const view of this.views.values()) this.layout(view)
  }

  private drawGrid(grid: VttGrid) {
    const g = this.gridLayer
    g.clear()
    const scene = this.scene!
    // The board's edge, so an empty board still shows where it ends.
    g.rect(0, 0, scene.width, scene.height).stroke({ width: 2, color: 0x000000, alpha: 0.4 })
    if (grid.type === 'none') return
    const s = grid.size
    const startX = ((grid.offsetX % s) + s) % s
    const startY = ((grid.offsetY % s) + s) % s
    for (let x = startX; x <= scene.width; x += s) g.moveTo(x, 0).lineTo(x, scene.height)
    for (let y = startY; y <= scene.height; y += s) g.moveTo(0, y).lineTo(scene.width, y)
    g.stroke({ width: 1, color: grid.color, alpha: grid.alpha, pixelLine: true })
  }

  // ── Items ────────────────────────────────────────────────────────────────

  setItems(items: Iterable<VttItem>, selection: string[], ghosts: Record<string, EngineGhost>) {
    this.selection = new Set(selection)
    this.ghosts = ghosts
    const seen = new Set<string>()
    const walls = new Map<string, WallItem>()
    const lights = new Map<string, LightItem>()
    for (const item of items) {
      if (item.kind === 'wall') {
        walls.set(item.id, item)
        continue
      }
      if (item.kind === 'light') {
        lights.set(item.id, item)
        continue
      }
      seen.add(item.id)
      let view = this.views.get(item.id)
      if (view && (view.kind === 'token') !== (item.kind === 'token')) {
        view.root.destroy({ children: true })
        this.views.delete(item.id)
        view = undefined
      }
      if (!view) {
        view = item.kind === 'token' ? this.createToken(item) : this.createShape(item)
        this.views.set(item.id, view)
      }
      const dragging =
        this.gesture?.kind === 'drag' && this.gesture.origins.has(item.id) && this.gesture.moved
      view.item = item as never
      const facing = this.facing.get(item.id)
      if (facing && item.kind === 'token' && item.data.rotation === facing.r) {
        this.facing.delete(item.id)
      }
      if (!dragging) this.layout(view)
    }
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue
      view.root.destroy({ children: true })
      this.views.delete(id)
    }
    this.walls = walls
    this.lights = lights
    this.drawWalls()
    this.drawDoors()
    this.drawLightIcons()
    this.lightingDirty = true
  }

  /** Life bars by token id (only those the viewer may see). */
  setBars(bars: Map<string, { value: number; max: number; color?: string }>) {
    this.bars = bars
    for (const view of this.views.values()) if (view.kind === 'token') this.layout(view)
  }

  /** Called when a texture arrives: tokens waiting for it get their image. */
  refreshTextures() {
    for (const view of this.views.values()) this.layout(view)
  }

  private layout(view: ItemView) {
    if (view.kind === 'token') this.layoutToken(view)
    else this.layoutShape(view)
  }

  private bindItem(root: Container, id: string) {
    root.eventMode = 'static'
    root.cursor = 'pointer'
    root.on('pointerdown', (e) => this.onItemDown(id, e))
  }

  private createToken(item: TokenItem): TokenView {
    const root = new Container()
    this.bindItem(root, item.id)
    const body = new Container()
    const face = new Graphics()
    const cut = new Graphics()
    const rim = new Graphics()
    body.addChild(face, cut, rim)
    const ring = new Graphics()
    const bar = new Graphics()
    const label = new Text({
      text: '',
      style: {
        fontFamily: 'Inter, sans-serif',
        fontSize: 14,
        fill: 0xf3e9d2,
        stroke: { color: 0x000000, width: 3 },
      },
    })
    label.anchor.set(0.5, 0)
    label.visible = false
    root.addChild(body, ring, bar, label)
    root.on('pointerover', () => (label.visible = true))
    root.on('pointerout', () => (label.visible = this.selection.has(item.id)))
    this.tokenLayer.addChild(root)
    return {
      kind: 'token',
      root,
      body,
      sprite: null,
      face,
      cut,
      rim,
      drawn: '',
      ring,
      bar,
      label,
      item,
      shown: { x: item.data.x, y: item.data.y },
      assetId: null,
    }
  }

  private createShape(item: ShapeItem): ShapeView {
    const root = new Container()
    this.bindItem(root, item.id)
    const body = new Graphics()
    const ring = new Graphics()
    root.addChild(body, ring)
    ;(item.kind === 'template' ? this.templateLayer : this.drawingLayer).addChild(root)
    return {
      kind: 'shape',
      root,
      body,
      ring,
      text: null,
      item,
      shown: { x: item.data.x, y: item.data.y },
    }
  }

  private cell() {
    return this.scene?.grid.size ?? 100
  }

  private layoutToken(view: TokenView) {
    const { data, hidden } = view.item
    const w = data.w * this.cell()
    const h = data.h * this.cell()
    if (view.assetId !== data.assetId || (!view.sprite && data.assetId)) {
      const texture = data.assetId ? this.textureOf(data.assetId) : null
      view.sprite?.destroy()
      view.sprite = null
      if (texture) {
        view.sprite = new Sprite(texture)
        view.sprite.anchor.set(0.5)
        view.body.addChildAt(view.sprite, 1)
        view.assetId = data.assetId
      } else {
        view.assetId = null
      }
      view.drawn = ''
    }
    // Without an image (yet) there is only the rim to show it by.
    const framed = data.frame !== false || !view.sprite
    this.drawTokenBody(view, w, h, framed)
    view.body.rotation = (this.rotationOf(view) * Math.PI) / 180
    const selected = this.selection.has(view.item.id)
    view.ring.clear()
    if (selected) {
      if (framed) view.ring.ellipse(0, 0, w / 2 + 3, h / 2 + 3)
      else view.ring.roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 6)
      view.ring.stroke({ width: 3, color: ACCENT })
    }
    // The life bar, just under the top edge.
    view.bar.clear()
    const bar = this.bars.get(view.item.id)
    if (bar && bar.max > 0) {
      const bh = Math.max(8, this.cell() * 0.11)
      const pct = Math.max(0, Math.min(1, bar.value / bar.max))
      // A bar with its own color may count up, where green for full would mislead.
      const color = bar.color ?? (pct > 0.5 ? 0x4caf50 : pct > 0.25 ? 0xe0a43a : 0xc0392b)
      view.bar
        .roundRect(-w / 2 + 4, -h / 2 + 2, w - 8, bh, bh / 2)
        .fill({ color: 0x000000, alpha: 0.6 })
      if (pct > 0) {
        view.bar
          .roundRect(-w / 2 + 5, -h / 2 + 3, (w - 10) * pct, bh - 2, (bh - 2) / 2)
          .fill({ color })
      }
    }
    view.label.text = data.name
    // In map units, so the name keeps its size next to the token at any zoom.
    view.label.style.fontSize = Math.max(14, this.cell() * 0.22)
    view.label.position.set(0, h / 2 + 4)
    view.label.visible = selected
    view.root.alpha = view.item.hidden || hidden ? 0.45 : 1
    view.root.zIndex = selected ? 1 : 0
  }

  /** A token's image, round inside its rim; without the rim, as it was uploaded. */
  private drawTokenBody(view: TokenView, w: number, h: number, framed: boolean) {
    const color = view.item.data.frameColor ?? DEFAULT_RIM_COLOR
    const drawn = [w, h, framed, color].join()
    if (view.drawn === drawn) return
    view.drawn = drawn
    const { sprite, face, cut, rim } = view
    face.clear()
    cut.clear()
    rim.clear()
    if (sprite) sprite.mask = null
    if (!framed) {
      sprite?.setSize(w, h)
      return
    }
    // Under the middle of the rim, so that no gap shows between them.
    const inner = rimWidth(w, h) * 0.7
    const rx = w / 2 - inner
    const ry = h / 2 - inner
    face.ellipse(0, 0, rx, ry).fill({ color: sprite ? 0x1c130b : 0x5a3d22 })
    if (sprite) {
      const { width, height } = sprite.texture
      sprite.scale.set(Math.max((rx * 2) / width, (ry * 2) / height))
      cut.ellipse(0, 0, rx, ry).fill({ color: 0xffffff })
      sprite.mask = cut
    }
    drawRim(rim, w, h, color)
  }

  private layoutShape(view: ShapeView) {
    const g = view.body
    g.clear()
    view.text?.destroy()
    view.text = null
    if (view.item.kind === 'template') {
      this.drawTemplate(g, view.item.data, true)
    } else {
      view.text = this.drawDrawing(g, view.item.data, true)
      if (view.text) view.root.addChild(view.text)
    }
    view.ring.clear()
    if (this.selection.has(view.item.id)) {
      const b = g.getLocalBounds()
      const pad = 6
      view.ring
        .rect(b.x - pad, b.y - pad, b.width + pad * 2, b.height + pad * 2)
        .stroke({ width: 2, color: ACCENT, pixelLine: true })
    }
    view.root.alpha = view.item.hidden ? 0.45 : 1
  }

  /** A drawing, relative to its origin (null, or the text object of a text drawing). */
  private drawDrawing(g: Graphics, d: DrawingData, relative: boolean): Text | null {
    const ox = relative ? 0 : d.x
    const oy = relative ? 0 : d.y
    const stroke =
      d.strokeWidth > 0
        ? { width: d.strokeWidth, color: d.stroke, cap: 'round' as const, join: 'round' as const }
        : null
    const fill = d.fill ? { color: d.fill, alpha: d.fillAlpha } : null
    switch (d.shape) {
      case 'rect':
        g.rect(ox, oy, d.w, d.h)
        break
      case 'ellipse':
        g.ellipse(ox + d.w / 2, oy + d.h / 2, d.w / 2, d.h / 2)
        break
      case 'free':
      case 'polygon': {
        const pts = d.points
        if (pts.length < 2) return null
        g.moveTo(ox + pts[0]!, oy + pts[1]!)
        for (let i = 2; i + 1 < pts.length; i += 2) g.lineTo(ox + pts[i]!, oy + pts[i + 1]!)
        if (d.shape === 'polygon') g.closePath()
        break
      }
      case 'text': {
        const text = new Text({
          text: d.text,
          style: {
            fontFamily: 'Inter, sans-serif',
            fontSize: d.fontSize,
            fontWeight: '600',
            fill: d.stroke,
            stroke: { color: 0x000000, width: Math.max(2, d.fontSize / 10) },
          },
        })
        text.position.set(ox, oy)
        // An invisible box under the text, so it can be clicked and selected.
        g.rect(ox, oy, text.width, text.height).fill({ color: 0x000000, alpha: 0.001 })
        return text
      }
    }
    if (fill && d.shape !== 'free') g.fill(fill)
    if (stroke) g.stroke(stroke)
    return null
  }

  /** An area: its cells and its outline (relative to its origin when `relative`). */
  private drawTemplate(g: Graphics, t: TemplateData, relative: boolean) {
    const grid = this.scene?.grid
    if (!grid) return
    const ox = relative ? t.x : 0
    const oy = relative ? t.y : 0
    const color = t.color
    for (const c of templateCells(t, grid)) {
      g.rect(
        c.col * grid.size + grid.offsetX - ox,
        c.row * grid.size + grid.offsetY - oy,
        grid.size,
        grid.size,
      )
    }
    g.fill({ color, alpha: 0.18 })
    const shape = templateShape(t, grid)
    if (shape.kind === 'circle') g.circle(shape.x - ox, shape.y - oy, shape.r)
    else g.poly(shape.points.flatMap((p) => [p.x - ox, p.y - oy]))
    g.fill({ color, alpha: 0.12 }).stroke({ width: 3, color, alpha: 0.9 })
  }

  /** Each frame; an error is logged once and the map keeps drawing (a throw would stop it for good). */
  private frame() {
    try {
      this.step()
    } catch (error) {
      if (!this.frameFailed) console.error('[vtt] frame failed', error)
      this.frameFailed = true
    }
  }

  private frameFailed = false

  private step() {
    this.slide()
    const now = performance.now()
    if (this.lightingDirty && now - this.lastLightingFrame > 33) {
      this.lastLightingFrame = now
      this.lightingDirty = false
      this.updateLighting()
    } else if (this.lighting?.hasAnimation && now - this.lastLightingFrame > 40) {
      this.lastLightingFrame = now
      this.lighting.render(this.viewer.gm && !this.viewer.viewAs, now)
    }
  }

  /** Where a token faces now: turned by this viewer, by someone else live, or as saved. */
  private rotationOf(view: TokenView): number {
    const id = view.item.id
    return this.facing.get(id)?.r ?? this.ghosts[id]?.r ?? view.item.data.rotation
  }

  /** The direction a token looks, in degrees from east (rotation 0 faces down). */
  private lookOf(view: TokenView): number {
    return this.rotationOf(view) + 90
  }

  /** Selected tokens this viewer moves turn toward the cursor (unless set not to). */
  private faceCursor(p: Point) {
    for (const id of this.selection) {
      const view = this.views.get(id)
      if (!view || view.kind !== 'token') continue
      const d = view.item.data
      if (!d.faceCursor || d.locked || !this.events.canDrag(view.item)) continue
      const c = this.tokenCenter(view)
      const dx = p.x - c.x
      const dy = p.y - c.y
      // Over the token itself it keeps facing where it was.
      if (Math.hypot(dx, dy) < (this.cell() * Math.max(d.w, d.h)) / 2) continue
      const r = (Math.round((Math.atan2(dy, dx) * 180) / Math.PI - 90) + 360) % 360
      const turn = Math.abs(((r - this.rotationOf(view) + 540) % 360) - 180)
      if (turn < 2) continue
      this.facing.set(id, { r, at: performance.now() })
      this.layout(view)
      if (d.vision.angle < 360 || d.light.angle < 360) this.lightingDirty = true
      this.events.onFace(id, r)
    }
  }

  private tokenCenter(view: TokenView): Point {
    return {
      x: view.shown.x + (view.item.data.w * this.cell()) / 2,
      y: view.shown.y + (view.item.data.h * this.cell()) / 2,
    }
  }

  /** Light, sight and fog worked out again, and who is seen. */
  private updateLighting() {
    const scene = this.scene
    const lighting = this.lighting
    if (!scene || !lighting) return
    const walls = wallsOf(this.walls.values())
    const sources: LightSource[] = []
    for (const l of this.lights.values()) {
      if (l.data.off) continue
      sources.push({ ...l.data, id: l.id, origin: { x: l.data.x, y: l.data.y } })
    }
    const tokens = [...this.views.values()].filter((v): v is TokenView => v.kind === 'token')
    for (const v of tokens) {
      const light = v.item.data.light
      if (light.dim <= 0 && light.bright <= 0) continue
      sources.push({
        ...light,
        id: v.item.id,
        origin: this.tokenCenter(v),
        direction: this.lookOf(v),
      })
    }
    lighting.setLights(sources, walls)

    const limited = scene.settings.tokenVision && (!this.viewer.gm || !!this.viewer.viewAs)
    let eyes: TokenView[] = []
    if (limited) {
      eyes = this.viewer.viewAs
        ? tokens.filter((v) => v.item.id === this.viewer.viewAs)
        : tokens.filter(
            (v) => v.item.data.vision.enabled && v.item.data.owners.includes(this.viewer.userId),
          )
    }
    const vision: VisionSource[] | null = limited
      ? eyes.map((v) => ({
          origin: this.tokenCenter(v),
          range: toPixels(v.item.data.vision.range, scene.grid),
          angle: v.item.data.vision.angle,
          direction: this.lookOf(v),
          mode: v.item.data.vision.mode,
        }))
      : null
    lighting.setSight(vision, walls)
    lighting.render(this.viewer.gm && !this.viewer.viewAs)

    // Others' tokens out of sight are not shown to players.
    for (const v of tokens) {
      const mine = eyes.includes(v) || v.item.data.owners.includes(this.viewer.userId)
      v.root.visible = !limited || this.viewer.gm || mine || lighting.sees(this.tokenCenter(v))
    }
    for (const icon of this.doorLayer.children) {
      const at = icon.position
      icon.visible = this.viewer.gm || !limited || lighting.sees({ x: at.x, y: at.y })
    }
  }

  /** Each frame: items slide toward where they are (others' moves and drags arrive smooth). */
  private slide() {
    const now = performance.now()
    for (const [id, f] of this.facing) {
      if (!this.selection.has(id) && now - f.at > 2000) {
        this.facing.delete(id)
        const view = this.views.get(id)
        if (view) this.layout(view)
      }
    }
    for (const view of this.views.values()) {
      const dragging = this.gesture?.kind === 'drag' && this.gesture.origins.has(view.item.id)
      if (dragging) continue
      const ghost = this.ghosts[view.item.id]
      const target = { x: ghost?.x ?? view.item.data.x, y: ghost?.y ?? view.item.data.y }
      const dx = target.x - view.shown.x
      const dy = target.y - view.shown.y
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
        if (dx !== 0 || dy !== 0) this.markMoved(view)
        view.shown = { x: target.x, y: target.y }
      } else {
        view.shown = { x: view.shown.x + dx * SLIDE, y: view.shown.y + dy * SLIDE }
        this.markMoved(view)
      }
      this.place(view, view.shown.x, view.shown.y)
    }
  }

  /** A token that sees or carries light moved: sight and light follow it. */
  private markMoved(view: ItemView) {
    if (view.kind !== 'token') return
    const d = view.item.data
    if (d.light.dim > 0 || d.light.bright > 0 || this.scene?.settings.tokenVision) {
      this.lightingDirty = true
    }
  }

  private place(view: ItemView, x: number, y: number) {
    if (view.kind === 'token') {
      const w = view.item.data.w * this.cell()
      const h = view.item.data.h * this.cell()
      view.root.position.set(x + w / 2, y + h / 2)
    } else {
      view.root.position.set(x, y)
    }
  }

  // ── Walls, doors and lights ──────────────────────────────────────────────

  private wallColor(w: WallData): number {
    if (w.door === 'secret') return 0xb05cff
    if (w.door === 'door') return 0xff9f43
    if (w.move === 'none') return 0xc9b6ff
    if (w.sight === 'none' && w.light === 'none') return 0x4fc3f7
    if (w.sight === 'limited' || w.light === 'limited') return 0x81c784
    if (w.sight !== 'normal' || w.light !== 'normal') return 0x26c6da
    return 0xf3e9d2
  }

  /** The walls (only while the walls tool is in hand), with a dragged end where it is now. */
  private drawWalls() {
    const g = this.wallLayer
    g.clear()
    if (this.tool.kind !== 'walls') return
    const zoom = this.world.scale.x
    const drag = this.gesture?.kind === 'wall-end' ? this.gesture : null
    for (const w of this.walls.values()) {
      const c = [...w.data.c] as [number, number, number, number]
      const moved = drag?.ids.find((d) => d.id === w.id)
      if (moved && drag) {
        for (const end of moved.ends) {
          c[end * 2] = drag.to.x
          c[end * 2 + 1] = drag.to.y
        }
      }
      const selected = this.selection.has(w.id)
      const color = selected ? ACCENT : this.wallColor(w.data)
      g.moveTo(c[0], c[1]).lineTo(c[2], c[3])
      g.stroke({ width: (selected ? 7 : 4) / zoom, color })
      const len = Math.hypot(c[2] - c[0], c[3] - c[1])
      if (w.data.dir !== 'both' && len > 0) {
        // The arrow points the way things pass: from the open side to the blocking one.
        const sign = w.data.dir === 'left' ? 1 : -1
        const nx = (((c[3] - c[1]) / len) * sign * 14) / zoom
        const ny = ((-(c[2] - c[0]) / len) * sign * 14) / zoom
        const mx = (c[0] + c[2]) / 2
        const my = (c[1] + c[3]) / 2
        const tip = { x: mx + nx, y: my + ny }
        g.moveTo(mx - nx, my - ny).lineTo(tip.x, tip.y)
        g.moveTo(tip.x - nx * 0.45 + ny * 0.35, tip.y - ny * 0.45 - nx * 0.35)
        g.lineTo(tip.x, tip.y)
        g.lineTo(tip.x - nx * 0.45 - ny * 0.35, tip.y - ny * 0.45 + nx * 0.35)
        g.stroke({ width: 3 / zoom, color })
      }
      for (const [x, y] of [
        [c[0], c[1]],
        [c[2], c[3]],
      ] as const) {
        g.circle(x, y, 4 / zoom)
          .fill({ color: 0x1a120a })
          .stroke({ width: 1.5 / zoom, color: 0xf3e9d2 })
      }
    }
  }

  /** A clickable icon in the middle of each door (secret ones only for the Mestre). */
  private drawDoors() {
    for (const child of this.doorLayer.removeChildren()) child.destroy({ children: true })
    const size = Math.max(18, this.cell() * 0.28)
    for (const w of this.walls.values()) {
      const d = w.data
      if (d.door === 'none' || (d.door === 'secret' && !this.viewer.gm)) continue
      const icon = new Graphics()
      const color =
        d.state === 'open'
          ? 0x4caf50
          : d.state === 'locked'
            ? 0xc0392b
            : d.door === 'secret'
              ? 0xb05cff
              : 0xff9f43
      icon
        .roundRect(-size / 2, -size / 2, size, size, size * 0.2)
        .fill({ color: 0x14100c, alpha: 0.85 })
      icon.stroke({ width: size * 0.1, color })
      if (d.state === 'open') {
        icon.rect(-size * 0.25, -size * 0.3, size * 0.2, size * 0.6).fill({ color })
      } else {
        icon.rect(-size * 0.22, -size * 0.3, size * 0.44, size * 0.6).fill({ color })
      }
      icon.position.set((d.c[0] + d.c[2]) / 2, (d.c[1] + d.c[3]) / 2)
      icon.eventMode = 'static'
      icon.cursor = 'pointer'
      icon.on('pointerdown', (e) => {
        e.stopPropagation()
        if (e.button === 0) {
          this.events.onDoor(w.id)
          // A click anywhere on the map but a token lets go of the selection.
          if (this.selection.size) {
            this.selection = new Set()
            this.events.onSelect([])
          }
        }
        if (e.button === 2) {
          const native = e.nativeEvent as PointerEvent
          this.events.onContext(w.id, native.clientX, native.clientY)
        }
      })
      this.doorLayer.addChild(icon)
    }
  }

  /**
   * Light icons (the lights tool), the same size on screen at any zoom, with
   * how far each reaches (full light, then half light) drawn around it. Drag
   * to move; right click (or double click) configures.
   */
  private drawLightIcons() {
    for (const child of this.lightIconLayer.removeChildren()) child.destroy({ children: true })
    const grid = this.scene?.grid
    if (!grid) return
    const zoom = this.world.scale.x
    const reach = new Graphics()
    reach.eventMode = 'none'
    this.lightIconLayer.addChild(reach)
    for (const l of this.lights.values()) {
      const selected = this.selection.has(l.id)
      const drag = this.gesture?.kind === 'light' && this.gesture.id === l.id ? this.gesture : null
      const at = drag ? drag.origin : { x: l.data.x, y: l.data.y }
      const color = l.data.off ? 0x777777 : l.data.color
      const dim = toPixels(Math.max(l.data.dim, l.data.bright), grid)
      const bright = toPixels(l.data.bright, grid)
      const ring = (r: number, alpha: number) => {
        if (r <= 0) return
        if (l.data.angle >= 360) {
          reach.circle(at.x, at.y, r)
        } else {
          const mid = (l.data.direction * Math.PI) / 180
          const half = (l.data.angle * Math.PI) / 360
          reach
            .moveTo(at.x, at.y)
            .arc(at.x, at.y, r, mid - half, mid + half)
            .lineTo(at.x, at.y)
        }
        reach.stroke({ width: (selected ? 2.5 : 1.5) / zoom, color, alpha })
      }
      ring(dim, selected ? 0.8 : 0.45)
      ring(bright, selected ? 1 : 0.75)

      const icon = new Graphics()
      // A small sun: rays around a disc, on a dark badge.
      icon.circle(0, 0, 15).fill({ color: 0x14100c, alpha: 0.9 })
      icon.stroke({ width: 2.5, color: selected ? ACCENT : 0xf3e9d2 })
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4
        icon.moveTo(Math.cos(t) * 7.5, Math.sin(t) * 7.5).lineTo(Math.cos(t) * 11, Math.sin(t) * 11)
      }
      icon.stroke({ width: 2, color, alpha: l.data.off ? 0.6 : 1 })
      icon.circle(0, 0, 5).fill({ color })
      if (l.data.luminosity < 0) icon.circle(0, 0, 3).fill({ color: 0x14100c })
      icon.scale.set(1 / zoom)
      icon.position.set(at.x, at.y)
      icon.eventMode = 'static'
      icon.cursor = 'move'
      icon.on('pointerdown', (e) => {
        e.stopPropagation()
        if (e.button === 2) {
          const native = e.nativeEvent as PointerEvent
          this.events.onContext(l.id, native.clientX, native.clientY)
          return
        }
        if (e.button !== 0) return
        if (this.isDoubleClick(e)) {
          const native = e.nativeEvent as PointerEvent
          this.events.onContext(l.id, native.clientX, native.clientY)
          return
        }
        this.selection = new Set([l.id])
        this.events.onSelect([l.id])
        this.gesture = {
          kind: 'light',
          id: l.id,
          startX: e.global.x,
          startY: e.global.y,
          origin: { x: l.data.x, y: l.data.y },
          moved: false,
        }
      })
      this.lightIconLayer.addChild(icon)
    }
  }

  /** A wall end (of any wall) within `tolerance`, the nearest. */
  private nearestEnd(p: Point, tolerance: number): Point | null {
    let best: Point | null = null
    let bestD = tolerance
    for (const w of this.walls.values()) {
      for (const end of [0, 1] as const) {
        const q = { x: w.data.c[end * 2]!, y: w.data.c[end * 2 + 1]! }
        const d = Math.hypot(q.x - p.x, q.y - p.y)
        if (d <= bestD) {
          bestD = d
          best = q
        }
      }
    }
    return best
  }

  private nearestWall(p: Point, tolerance: number): string | null {
    let best: string | null = null
    let bestD = tolerance
    for (const w of this.walls.values()) {
      const [x1, y1, x2, y2] = w.data.c
      const dx = x2 - x1
      const dy = y2 - y1
      const len = dx * dx + dy * dy
      const t = len ? Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / len)) : 0
      const d = Math.hypot(p.x - (x1 + t * dx), p.y - (y1 + t * dy))
      if (d <= bestD) {
        bestD = d
        best = w.id
      }
    }
    return best
  }

  /** Where a wall point lands: an existing end nearby, else a cell corner or middle. */
  private snapWall(p: Point, free: boolean): Point {
    const zoom = this.world.scale.x
    const end = this.nearestEnd(p, 10 / zoom)
    if (end) return end
    const g = this.scene?.grid
    if (free || !g || g.type === 'none') return { x: Math.round(p.x), y: Math.round(p.y) }
    const step = g.size / 2
    return {
      x: Math.round((p.x - g.offsetX) / step) * step + g.offsetX,
      y: Math.round((p.y - g.offsetY) / step) * step + g.offsetY,
    }
  }

  private wallDown(p: Point, e: FederatedPointerEvent) {
    if (this.tool.kind !== 'walls') return
    const zoom = this.world.scale.x
    if (!this.wallChain) {
      // Grab a wall end to drag it (with every wall that meets there).
      const end = this.nearestEnd(p, 10 / zoom)
      if (end) {
        const ids: { id: string; ends: (0 | 1)[] }[] = []
        for (const w of this.walls.values()) {
          const ends = ([0, 1] as const).filter(
            (i) => Math.hypot(w.data.c[i * 2]! - end.x, w.data.c[i * 2 + 1]! - end.y) < 0.5,
          )
          if (ends.length) ids.push({ id: w.id, ends })
        }
        this.gesture = { kind: 'wall-end', from: end, to: end, ids }
        return
      }
      const hit = this.nearestWall(p, 8 / zoom)
      if (hit) {
        const next = e.shiftKey
          ? this.selection.has(hit)
            ? [...this.selection].filter((s) => s !== hit)
            : [...this.selection, hit]
          : [hit]
        this.selection = new Set(next)
        this.events.onSelect(next)
        this.drawWalls()
        return
      }
    }
    const at = this.snapWall(p, e.shiftKey)
    if (this.wallChain && this.isDoubleClick(e)) {
      this.wallChain = null
      this.overlay.clear()
      return
    }
    if (!this.wallChain) this.isDoubleClick(e)
    if (this.wallChain && Math.hypot(at.x - this.wallChain.x, at.y - this.wallChain.y) > 1) {
      const { preset } = this.tool
      this.events.onCreate({
        kind: 'wall',
        data: {
          ...preset,
          c: [this.wallChain.x, this.wallChain.y, at.x, at.y],
          state: 'closed',
        },
      })
    }
    this.wallChain = at
  }

  private drawWallPreview(cursor: Point) {
    const o = this.overlay
    o.clear()
    if (!this.wallChain || this.tool.kind !== 'walls') return
    const zoom = this.world.scale.x
    o.moveTo(this.wallChain.x, this.wallChain.y).lineTo(cursor.x, cursor.y)
    o.stroke({ width: 3 / zoom, color: ACCENT, alpha: 0.8 })
    o.circle(cursor.x, cursor.y, 5 / zoom).fill({ color: ACCENT })
  }

  /** What the viewer explored before (a saved PNG). */
  loadExplored(image: string) {
    void this.lighting?.loadExplored(image).then(() => (this.lightingDirty = true))
  }

  /** The Mestre covered the scene again. */
  clearExplored() {
    this.lighting?.clearExplored()
    this.lightingDirty = true
  }

  // ── Rulers and pings ─────────────────────────────────────────────────────

  /** Others' rulers, by person. */
  setRemoteRulers(rulers: Record<string, { points: Point[]; color: string }>) {
    this.remoteRulers = rulers
    this.drawRulers()
  }

  private drawRulers() {
    if (!this.ready) return
    for (const child of this.rulerLayer.removeChildren()) child.destroy({ children: true })
    const own = this.ruler
      ? [...this.ruler.points, ...(this.ruler.cursor ? [this.ruler.cursor] : [])]
      : null
    if (own && own.length > 1) this.drawRuler(own, '#e0a43a')
    for (const r of Object.values(this.remoteRulers)) {
      if (r.points.length > 1) this.drawRuler(r.points, r.color)
    }
  }

  private drawRuler(points: Point[], color: string) {
    const grid = this.scene?.grid
    if (!grid) return
    const zoom = this.world.scale.x
    const g = new Graphics()
    const width = 4 / zoom
    g.moveTo(points[0]!.x, points[0]!.y)
    for (const p of points.slice(1)) g.lineTo(p.x, p.y)
    g.stroke({ width: width + 3 / zoom, color: 0x000000, alpha: 0.6 })
    g.moveTo(points[0]!.x, points[0]!.y)
    for (const p of points.slice(1)) g.lineTo(p.x, p.y)
    g.stroke({ width, color })
    for (const p of points)
      g.circle(p.x, p.y, 6 / zoom)
        .fill({ color })
        .stroke({ width: 2 / zoom, color: 0x000000 })
    this.rulerLayer.addChild(g)
    const legs = measurePath(points, grid)
    const total = legs.reduce((a, b) => a + b, 0)
    const last = points[points.length - 1]!
    const label = new Text({
      text:
        legs.length > 1
          ? `${formatDistance(total, grid)}  (+${formatDistance(legs[legs.length - 1]!, grid)})`
          : formatDistance(total, grid),
      style: {
        fontFamily: 'Inter, sans-serif',
        fontSize: 15 / zoom,
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 / zoom },
      },
    })
    label.position.set(last.x + 12 / zoom, last.y - 26 / zoom)
    this.rulerLayer.addChild(label)
  }

  private snapPoint(p: Point, free: boolean): Point {
    return !this.scene || free ? p : cellCenter(p, this.scene.grid)
  }

  private endRuler() {
    this.ruler = null
    this.events.onRuler(null)
    this.drawRulers()
  }

  /** A ping's ripple here, in a color. */
  ping(x: number, y: number, color: string) {
    if (!this.ready) return
    const g = new Graphics()
    g.position.set(x, y)
    this.pingLayer.addChild(g)
    const start = performance.now()
    const tick = () => {
      const t = (performance.now() - start) / PING_MS
      if (t >= 1 || g.destroyed) {
        this.app.ticker.remove(tick)
        if (!g.destroyed) g.destroy()
        return
      }
      const zoom = this.world.scale.x
      g.clear()
      for (const k of [0, 0.33]) {
        const p = (t + k) % 1
        g.circle(0, 0, (14 + p * 70) / zoom).stroke({ width: 4 / zoom, color, alpha: 1 - p })
      }
      g.circle(0, 0, 6 / zoom).fill({ color, alpha: 1 - t })
    }
    this.app.ticker.add(tick)
  }

  // ── Input ────────────────────────────────────────────────────────────────

  /** A click anywhere off the map (a menu, a dialog, the chat) lets go of the tokens. */
  private onOutside = (e: PointerEvent) => {
    if (e.target !== this.app.canvas) this.releaseTokens()
  }

  /** Selected tokens are let go (walls and the rest stay selected, for their menus). */
  private releaseTokens = () => {
    const kept = [...this.selection].filter((id) => this.views.get(id)?.kind !== 'token')
    if (kept.length === this.selection.size) return
    this.selection = new Set(kept)
    this.events.onSelect(kept)
    for (const view of this.views.values()) if (view.kind === 'token') this.layout(view)
  }

  private onKey = (e: KeyboardEvent) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '')
    if (e.key === 'Alt') this.altDown = e.type === 'keydown'
    if (typing) return
    if (e.code === 'Space') this.spaceDown = e.type === 'keydown'
    if (
      e.type === 'keydown' &&
      e.key === 'Escape' &&
      (this.ruler || this.polygon || this.wallChain)
    ) {
      this.cancelTool()
    }
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const rect = this.app.canvas.getBoundingClientRect()
    const sx = e.clientX - rect.left
    const sy = e.clientY - rect.top
    const before = this.world.toLocal({ x: sx, y: sy })
    const factor = Math.exp(-e.deltaY * 0.0015)
    const scale = clamp(this.world.scale.x * factor, MIN_ZOOM, MAX_ZOOM)
    this.world.scale.set(scale)
    this.world.position.set(sx - before.x * scale, sy - before.y * scale)
    this.fitted = false
    this.zoomed()
  }

  private isDoubleClick(e: FederatedPointerEvent): boolean {
    const now = performance.now()
    const double =
      now - this.lastClick.at < DOUBLE_CLICK_MS &&
      Math.hypot(e.global.x - this.lastClick.x, e.global.y - this.lastClick.y) < 6
    this.lastClick = { at: double ? 0 : now, x: e.global.x, y: e.global.y }
    return double
  }

  private onStageDown(e: FederatedPointerEvent) {
    if (e.button === 2) {
      // Right click ends a ruler, polygon or wall chain in progress; otherwise it is a context click or a pan.
      if (this.ruler || this.polygon || this.wallChain) {
        this.cancelTool()
        return
      }
      if (this.tool.kind === 'walls') {
        const p = this.world.toLocal(e.global)
        const hit = this.nearestWall(p, 8 / this.world.scale.x)
        if (hit) {
          this.gesture = {
            kind: 'context',
            id: hit,
            startX: e.global.x,
            startY: e.global.y,
            moved: false,
          }
          return
        }
      }
      this.gesture = {
        kind: 'context',
        id: null,
        startX: e.global.x,
        startY: e.global.y,
        moved: false,
      }
      return
    }
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.startPan(e)
      return
    }
    if (e.button !== 0) return
    const p = this.world.toLocal(e.global)
    if (e.altKey || this.altDown || this.tool.kind === 'ping') {
      this.events.onPing(p.x, p.y, e.shiftKey)
      return
    }
    const free = e.shiftKey
    switch (this.tool.kind) {
      case 'select':
        this.gesture = { kind: 'press', at: p, startX: e.global.x, startY: e.global.y }
        // Holding still on the map pings.
        this.longPress = setTimeout(() => {
          if (this.gesture?.kind === 'press') {
            this.gesture = null
            this.events.onPing(p.x, p.y, false)
          }
        }, LONG_PRESS_MS)
        return
      case 'ruler': {
        const at = this.snapPoint(p, free)
        if (this.isDoubleClick(e) && this.ruler) {
          this.endRuler()
          return
        }
        if (!this.ruler) this.ruler = { points: [at], cursor: at, lastTick: 0, dragging: true }
        else {
          this.ruler.points.push(at)
          this.ruler.dragging = true
        }
        this.drawRulers()
        return
      }
      case 'draw': {
        const shape = this.tool.shape
        if (shape === 'text') {
          const native = e.nativeEvent as PointerEvent
          this.events.onText(p, native.clientX, native.clientY)
          return
        }
        if (shape === 'polygon') {
          if (this.polygon && this.isDoubleClick(e)) {
            this.finishPolygon()
            return
          }
          this.isDoubleClick(e)
          this.polygon = [...(this.polygon ?? []), p]
          this.drawPreview(p)
          return
        }
        if (shape === 'free') this.gesture = { kind: 'free', points: [p] }
        else this.gesture = { kind: 'box-shape', shape, x0: p.x, y0: p.y, x1: p.x, y1: p.y }
        return
      }
      case 'template': {
        // Areas start on a cell corner or middle (whichever is nearer).
        const g = this.scene?.grid
        const origin =
          g && g.type !== 'none' && !free
            ? {
                x: Math.round((p.x - g.offsetX) / (g.size / 2)) * (g.size / 2) + g.offsetX,
                y: Math.round((p.y - g.offsetY) / (g.size / 2)) * (g.size / 2) + g.offsetY,
              }
            : p
        this.gesture = { kind: 'template', origin, end: origin }
        return
      }
      case 'walls':
        this.wallDown(p, e)
        return
      case 'lights': {
        const g = this.scene?.grid
        const unit = g?.distance ?? 1
        this.events.onCreate({
          kind: 'light',
          data: lightDataSchema.parse({
            x: Math.round(p.x),
            y: Math.round(p.y),
            bright: unit * 2,
            dim: unit * 4,
          }),
        })
        return
      }
    }
  }

  private startPan(e: FederatedPointerEvent) {
    this.gesture = {
      kind: 'pan',
      startX: e.global.x,
      startY: e.global.y,
      camX: this.world.x,
      camY: this.world.y,
      moved: false,
    }
  }

  private onItemDown(id: string, e: FederatedPointerEvent) {
    if (this.tool.kind !== 'select') return
    e.stopPropagation()
    if (e.button === 2) {
      this.gesture = { kind: 'context', id, startX: e.global.x, startY: e.global.y, moved: false }
      return
    }
    if (e.button === 1 || (e.button === 0 && this.spaceDown)) {
      this.startPan(e)
      return
    }
    if (e.button !== 0) return
    if (e.altKey || this.altDown) {
      const p = this.world.toLocal(e.global)
      this.events.onPing(p.x, p.y, e.shiftKey)
      return
    }
    let selection = [...this.selection]
    if (e.shiftKey) {
      selection = this.selection.has(id) ? selection.filter((s) => s !== id) : [...selection, id]
    } else if (!this.selection.has(id)) {
      selection = [id]
    }
    this.selection = new Set(selection)
    this.events.onSelect(selection)
    const origins = new Map<string, Point>()
    for (const sid of selection) {
      const view = this.views.get(sid)
      if (view && this.events.canDrag(view.item)) {
        origins.set(sid, { x: view.item.data.x, y: view.item.data.y })
      }
    }
    if (!origins.has(id)) return
    this.gesture = {
      kind: 'drag',
      startX: e.global.x,
      startY: e.global.y,
      origins,
      moved: false,
      lastTick: 0,
      lead: id,
    }
  }

  private onMove(e: FederatedPointerEvent) {
    const p = this.world.toLocal(e.global)
    // The ruler follows the pointer even between clicks.
    if (this.ruler) {
      this.ruler.cursor = this.snapPoint(p, e.shiftKey)
      this.drawRulers()
      const now = performance.now()
      if (now - this.ruler.lastTick > RULER_TICK_MS) {
        this.ruler.lastTick = now
        this.events.onRuler([...this.ruler.points, this.ruler.cursor])
      }
    }
    if (this.polygon) this.drawPreview(p)
    if (this.wallChain) this.drawWallPreview(this.snapWall(p, e.shiftKey))
    // Only with the pointer on the map itself (not over a menu or dialog on top of it).
    const overMap = (e.nativeEvent as PointerEvent | undefined)?.target === this.app.canvas
    if (this.tool.kind === 'select' && !this.gesture && this.selection.size && overMap) {
      this.faceCursor(p)
    }
    const g = this.gesture
    if (!g) return
    switch (g.kind) {
      case 'wall-end':
        g.to = this.snapWall(p, e.shiftKey)
        this.drawWalls()
        return
      case 'light': {
        const scale = this.world.scale.x
        if (!g.moved && Math.hypot(e.global.x - g.startX, e.global.y - g.startY) < 3) return
        g.moved = true
        const light = this.lights.get(g.id)
        if (!light) return
        g.origin = {
          x: light.data.x + (e.global.x - g.startX) / scale,
          y: light.data.y + (e.global.y - g.startY) / scale,
        }
        this.drawLightIcons()
        return
      }
      case 'press':
        if (Math.hypot(e.global.x - g.startX, e.global.y - g.startY) > 4) {
          if (this.longPress) clearTimeout(this.longPress)
          this.gesture = {
            kind: 'box',
            x0: g.at.x,
            y0: g.at.y,
            x1: p.x,
            y1: p.y,
            additive: e.shiftKey,
          }
        }
        return
      case 'context':
        if (Math.hypot(e.global.x - g.startX, e.global.y - g.startY) > 4) {
          // A right drag pans instead.
          this.gesture = {
            kind: 'pan',
            startX: g.startX,
            startY: g.startY,
            camX: this.world.x,
            camY: this.world.y,
            moved: true,
          }
        }
        return
      case 'pan':
        g.moved = true
        this.fitted = false
        this.world.position.set(g.camX + e.global.x - g.startX, g.camY + e.global.y - g.startY)
        return
      case 'box':
        g.x1 = p.x
        g.y1 = p.y
        this.overlay.clear()
        this.overlay
          .rect(
            Math.min(g.x0, g.x1),
            Math.min(g.y0, g.y1),
            Math.abs(g.x1 - g.x0),
            Math.abs(g.y1 - g.y0),
          )
          .fill({ color: ACCENT, alpha: 0.08 })
          .stroke({ width: 1, color: ACCENT, pixelLine: true })
        return
      case 'free': {
        const last = g.points[g.points.length - 1]!
        if (Math.hypot(p.x - last.x, p.y - last.y) * this.world.scale.x > 3) g.points.push(p)
        this.drawPreview(p)
        return
      }
      case 'box-shape':
        g.x1 = p.x
        g.y1 = p.y
        this.drawPreview(p)
        return
      case 'template':
        g.end = p
        this.drawPreview(p)
        return
      case 'drag': {
        const scale = this.world.scale.x
        const dx = (e.global.x - g.startX) / scale
        const dy = (e.global.y - g.startY) / scale
        if (!g.moved && Math.hypot(e.global.x - g.startX, e.global.y - g.startY) < 3) return
        g.moved = true
        for (const [id, origin] of g.origins) {
          const view = this.views.get(id)
          if (!view) continue
          view.shown = { x: origin.x + dx, y: origin.y + dy }
          this.place(view, view.shown.x, view.shown.y)
        }
        const now = performance.now()
        if (now - g.lastTick > DRAG_TICK_MS) {
          g.lastTick = now
          const lead = this.views.get(g.lead)
          if (lead?.kind === 'token') this.events.onDragTick(g.lead, lead.shown.x, lead.shown.y)
        }
      }
    }
  }

  /** What the drawing or area being made looks like now. */
  private drawPreview(p: Point) {
    const o = this.overlay
    o.clear()
    const g = this.gesture
    if (this.tool.kind === 'draw') {
      const style = this.tool.style
      const preview = (d: Partial<DrawingData>) =>
        this.drawDrawing(o, { ...previewDrawing(style), ...d } as DrawingData, false)
      if (this.polygon) {
        const pts = [...this.polygon, p]
        preview({
          shape: 'free',
          x: 0,
          y: 0,
          points: pts.flatMap((q) => [q.x, q.y]),
        })
      } else if (g?.kind === 'free') {
        preview({ shape: 'free', x: 0, y: 0, points: g.points.flatMap((q) => [q.x, q.y]) })
      } else if (g?.kind === 'box-shape') {
        preview({
          shape: g.shape,
          x: Math.min(g.x0, g.x1),
          y: Math.min(g.y0, g.y1),
          w: Math.abs(g.x1 - g.x0),
          h: Math.abs(g.y1 - g.y0),
        })
      }
    } else if (this.tool.kind === 'template' && g?.kind === 'template') {
      const t = this.templateFrom(g.origin, g.end, false)
      if (t) {
        this.drawTemplate(o, t, false)
        const grid = this.scene!.grid
        const zoom = this.world.scale.x
        const label = formatDistance(Math.round(t.distance * 100) / 100, grid)
        o.circle(g.end.x, g.end.y, 3 / zoom).fill({ color: 0xffffff })
        // The size, next to the pointer.
        if (!this.previewLabel) {
          this.previewLabel = new Text({
            text: '',
            style: {
              fontFamily: 'Inter, sans-serif',
              fontWeight: '700',
              fill: 0xffffff,
              stroke: { color: 0x000000, width: 4 },
            },
          })
          this.world.addChild(this.previewLabel)
        }
        this.previewLabel.text = label
        this.previewLabel.style.fontSize = 15 / zoom
        this.previewLabel.style.stroke = { color: 0x000000, width: 4 / zoom }
        this.previewLabel.visible = true
        this.previewLabel.position.set(g.end.x + 12 / zoom, g.end.y - 26 / zoom)
        return
      }
    }
    if (this.previewLabel) this.previewLabel.visible = false
  }

  private previewLabel: Text | null = null

  /** The area from its origin to where the pointer is (sizes snap to whole cells). */
  private templateFrom(origin: Point, end: Point, free: boolean): TemplateData | null {
    if (this.tool.kind !== 'template' || !this.scene) return null
    const grid = this.scene.grid
    const px = Math.hypot(end.x - origin.x, end.y - origin.y)
    let distance = (px / grid.size) * grid.distance
    if (!free && grid.type !== 'none')
      distance = Math.max(grid.distance, Math.round(distance / grid.distance) * grid.distance)
    if (distance <= 0) return null
    const direction = (Math.atan2(end.y - origin.y, end.x - origin.x) * 180) / Math.PI
    return {
      shape: this.tool.shape,
      x: origin.x,
      y: origin.y,
      distance,
      direction: this.tool.shape === 'circle' ? 0 : direction,
      angle: this.tool.angle,
      width: this.tool.width,
      color: this.tool.color,
    }
  }

  private finishPolygon() {
    const pts = this.polygon
    this.polygon = null
    this.overlay.clear()
    if (!pts || pts.length < 3 || this.tool.kind !== 'draw') return
    const o = pts[0]!
    this.events.onCreate({
      kind: 'drawing',
      data: {
        ...previewDrawing(this.tool.style),
        shape: 'polygon',
        x: o.x,
        y: o.y,
        points: pts.flatMap((q) => [round(q.x - o.x), round(q.y - o.y)]),
      },
    })
  }

  private onUp(e: FederatedPointerEvent) {
    if (this.longPress) {
      clearTimeout(this.longPress)
      this.longPress = null
    }
    const g = this.gesture
    this.gesture = null
    // A ruler dragged out with the button held ends when it is let go.
    if (this.ruler?.dragging) {
      this.ruler.dragging = false
      const p = this.snapPoint(this.world.toLocal(e.global), e.shiftKey)
      const last = this.ruler.points[this.ruler.points.length - 1]!
      if (
        this.ruler.points.length === 1 &&
        Math.hypot(p.x - last.x, p.y - last.y) > (this.scene?.grid.size ?? 50) / 2
      ) {
        this.ruler.points.push(p)
        this.events.onRuler(this.ruler.points)
        setTimeout(() => this.endRuler(), 1200)
        this.ruler.cursor = null
        this.drawRulers()
      }
    }
    if (!g) return
    switch (g.kind) {
      case 'wall-end': {
        if (Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y) < 0.5) {
          this.drawWalls()
          return
        }
        const updates: { id: string; data: WallData }[] = []
        for (const { id, ends } of g.ids) {
          const w = this.walls.get(id)
          if (!w) continue
          const c = [...w.data.c] as [number, number, number, number]
          for (const end of ends) {
            c[end * 2] = g.to.x
            c[end * 2 + 1] = g.to.y
          }
          updates.push({ id, data: { ...w.data, c } })
        }
        this.events.onUpdate(updates)
        return
      }
      case 'light': {
        const light = this.lights.get(g.id)
        if (!g.moved || !light) return
        this.events.onUpdate([
          {
            id: g.id,
            data: { ...light.data, x: Math.round(g.origin.x), y: Math.round(g.origin.y) },
          },
        ])
        return
      }
      case 'context': {
        const native = e.nativeEvent as PointerEvent
        this.events.onContext(g.id, native.clientX, native.clientY)
        return
      }
      case 'press':
        // A click on the empty map clears the selection.
        this.selection = new Set()
        this.events.onSelect([])
        return
      case 'box': {
        this.overlay.clear()
        const x0 = Math.min(g.x0, g.x1)
        const y0 = Math.min(g.y0, g.y1)
        const x1 = Math.max(g.x0, g.x1)
        const y1 = Math.max(g.y0, g.y1)
        const picked: string[] = []
        for (const view of this.views.values()) {
          const b = view.root.getBounds()
          const c = this.world.toLocal({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
          if (c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1) picked.push(view.item.id)
        }
        const next = g.additive ? [...new Set([...this.selection, ...picked])] : picked
        this.selection = new Set(next)
        this.events.onSelect(next)
        return
      }
      case 'free': {
        this.overlay.clear()
        if (g.points.length < 2 || this.tool.kind !== 'draw') return
        const o = g.points[0]!
        this.events.onCreate({
          kind: 'drawing',
          data: {
            ...previewDrawing(this.tool.style),
            shape: 'free',
            x: round(o.x),
            y: round(o.y),
            points: simplify(g.points).flatMap((q) => [round(q.x - o.x), round(q.y - o.y)]),
          },
        })
        return
      }
      case 'box-shape': {
        this.overlay.clear()
        const w = Math.abs(g.x1 - g.x0)
        const h = Math.abs(g.y1 - g.y0)
        if (w * this.world.scale.x < 4 && h * this.world.scale.x < 4) return
        if (this.tool.kind !== 'draw') return
        this.events.onCreate({
          kind: 'drawing',
          data: {
            ...previewDrawing(this.tool.style),
            shape: g.shape,
            x: round(Math.min(g.x0, g.x1)),
            y: round(Math.min(g.y0, g.y1)),
            w: round(w),
            h: round(h),
          },
        })
        return
      }
      case 'template': {
        this.overlay.clear()
        if (this.previewLabel) this.previewLabel.visible = false
        const t = this.templateFrom(g.origin, g.end, e.shiftKey)
        const px = Math.hypot(g.end.x - g.origin.x, g.end.y - g.origin.y) * this.world.scale.x
        if (t && px > 8) this.events.onCreate({ kind: 'template', data: t })
        return
      }
      case 'drag': {
        if (!g.moved || !this.scene) return
        const free = e.shiftKey
        const moves: { id: string; x: number; y: number }[] = []
        for (const id of g.origins.keys()) {
          const view = this.views.get(id)
          if (!view) continue
          let at = { x: Math.round(view.shown.x), y: Math.round(view.shown.y) }
          if (view.kind === 'token' && !free) {
            const { w, h } = view.item.data
            at = snapToken(view.shown.x, view.shown.y, w, h, this.scene.grid)
          }
          moves.push({ id, ...at })
        }
        this.events.onMove(moves, e.ctrlKey)
      }
    }
  }

  // ── Camera ───────────────────────────────────────────────────────────────

  /** A point on screen (client coordinates) on the map. */
  toWorld(clientX: number, clientY: number): Point {
    const rect = this.app.canvas.getBoundingClientRect()
    return this.world.toLocal({ x: clientX - rect.left, y: clientY - rect.top })
  }

  /**
   * After a resize: a framed map is framed again; otherwise what was in the
   * middle of the view stays in the middle.
   */
  private onResize() {
    if (!this.ready || this.destroyed) return
    this.app.resize()
    const { width, height } = this.app.screen
    if (width === this.size.width && height === this.size.height) return
    if (this.fitted) {
      this.fit()
    } else {
      this.world.position.set(
        this.world.x + (width - this.size.width) / 2,
        this.world.y + (height - this.size.height) / 2,
      )
    }
    this.size = { width, height }
  }

  /** The whole map in view. */
  fit() {
    if (!this.scene || !this.ready) return
    this.fitted = true
    const { width, height } = this.app.screen
    const scale = clamp(
      Math.min(width / this.scene.width, height / this.scene.height) * 0.95,
      MIN_ZOOM,
      MAX_ZOOM,
    )
    this.world.scale.set(scale)
    this.world.position.set(
      (width - this.scene.width * scale) / 2,
      (height - this.scene.height * scale) / 2,
    )
    this.zoomed()
  }

  /** After a zoom: what is drawn at a fixed size on screen is drawn again. */
  private zoomed() {
    this.drawRulers()
    if (this.tool.kind === 'walls') this.drawWalls()
    if (this.tool.kind === 'lights') this.drawLightIcons()
  }

  /** Centers the view on a map point. */
  centerOn(x: number, y: number) {
    if (!this.ready) return
    const { width, height } = this.app.screen
    const scale = this.world.scale.x
    this.fitted = false
    this.world.position.set(width / 2 - x * scale, height / 2 - y * scale)
  }

  private cameraKey() {
    return this.scene ? `vtt-camera:${this.scene.id}` : null
  }

  private saveCamera() {
    const key = this.cameraKey()
    if (!key || !this.ready) return
    localStorage.setItem(
      key,
      JSON.stringify({ x: this.world.x, y: this.world.y, s: this.world.scale.x, f: this.fitted }),
    )
  }

  private restoreCamera(): boolean {
    const key = this.cameraKey()
    const raw = key ? localStorage.getItem(key) : null
    if (!raw) return false
    try {
      const { x, y, s, f } = JSON.parse(raw) as { x: number; y: number; s: number; f?: boolean }
      // A framed map is framed again for this size of the felt.
      if (f) {
        this.fit()
        return true
      }
      this.world.scale.set(clamp(s, MIN_ZOOM, MAX_ZOOM))
      this.world.position.set(x, y)
      this.fitted = false
      this.zoomed()
      return true
    } catch {
      return false
    }
  }

  get screen(): Rectangle {
    return this.app.screen
  }
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const round = (n: number) => Math.round(n * 10) / 10

function previewDrawing(style: DrawStyle): Omit<DrawingData, 'shape' | 'x' | 'y'> {
  return {
    w: 0,
    h: 0,
    points: [],
    text: '',
    fontSize: style.fontSize,
    stroke: style.stroke,
    strokeWidth: style.strokeWidth,
    fill: style.fill,
    fillAlpha: style.fillAlpha,
  }
}

/** Fewer points for a free line: drops those nearly on the line between their neighbours. */
function simplify(points: Point[], tolerance = 1.5): Point[] {
  if (points.length <= 2) return points
  const out = [points[0]!]
  for (let i = 1; i < points.length - 1; i++) {
    const a = out[out.length - 1]!
    const b = points[i]!
    const c = points[i + 1]!
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y))
    const len = Math.hypot(c.x - a.x, c.y - a.y) || 1
    if (area / len > tolerance) out.push(b)
  }
  out.push(points[points.length - 1]!)
  return out.slice(0, 2000)
}
