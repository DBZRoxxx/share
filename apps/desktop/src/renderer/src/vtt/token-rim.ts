import { Color, type Graphics } from 'pixi.js'

/** The rim of a token without a color of its own. */
export const DEFAULT_RIM_COLOR = '#c89a4b'

/** How thick the rim of a `w` × `h` token is. */
export const rimWidth = (w: number, h: number) => Math.max(3, Math.min(w, h) * 0.11)

const mix = (color: string, other: number, amount: number): number => {
  const [r, g, b] = new Color(color).toRgbArray() as [number, number, number]
  const [or, og, ob] = new Color(other).toRgbArray() as [number, number, number]
  const at = (from: number, to: number) => from + (to - from) * amount
  return new Color([at(r, or), at(g, og), at(b, ob)]).toNumber()
}

/**
 * The ornate rim around a token, centred on (0, 0) and inside its `w` × `h`
 * box: a dark edge, the colored band with a shine, rivets, and a point where
 * the token faces (down, before it turns). It turns with the token.
 */
export function drawRim(g: Graphics, w: number, h: number, color: string) {
  const band = rimWidth(w, h)
  // The point reaches the edge of the box; the rim stays a little inside.
  const inset = band * 0.25
  const rx = w / 2 - inset - band / 2
  const ry = h / 2 - inset - band / 2
  const dark = mix(color, 0x0d0704, 0.72)
  const light = mix(color, 0xfff0cc, 0.6)
  const on = (angle: number, out = 0) => ({
    x: Math.cos(angle) * (rx + out),
    y: Math.sin(angle) * (ry + out),
  })
  const arc = (from: number, to: number, out: number) => {
    const steps = 24
    const points: number[] = []
    for (let i = 0; i <= steps; i++) {
      const p = on(from + ((to - from) * i) / steps, out)
      points.push(p.x, p.y)
    }
    return g.poly(points, false)
  }

  g.ellipse(0, 0, rx, ry).stroke({ width: band, color: dark })
  g.ellipse(0, 0, rx, ry).stroke({ width: band * 0.6, color: new Color(color).toNumber() })
  const shine = { width: band * 0.16, cap: 'round' as const }
  arc(Math.PI * 1.08, Math.PI * 1.62, band * 0.12).stroke({ ...shine, color: light, alpha: 0.9 })
  arc(Math.PI * 0.08, Math.PI * 0.4, -band * 0.12).stroke({ ...shine, color: dark, alpha: 0.6 })

  for (const angle of [0.25, 0.75, 1.25, 1.75]) {
    const p = on(Math.PI * angle)
    g.circle(p.x, p.y, band * 0.42).fill({ color: dark })
    g.circle(p.x, p.y, band * 0.27).fill({ color: light })
  }
  for (const angle of [0, 1, 1.5]) {
    const p = on(Math.PI * angle)
    const s = band * 0.5
    g.poly([p.x, p.y - s, p.x + s, p.y, p.x, p.y + s, p.x - s, p.y])
      .fill({ color: light })
      .stroke({ width: band * 0.14, color: dark })
  }
  // Where it faces: a spearhead set in the rim, with a ridge down its middle.
  const tip = h / 2 + band * 0.3
  const base = ry - band * 0.95
  const half = band * 0.8
  g.poly([0, tip, half, ry - band * 0.15, 0, base, -half, ry - band * 0.15])
    .fill({ color: light })
    .stroke({ width: band * 0.2, color: dark, join: 'miter' })
  g.poly([0, tip - band * 0.3, half * 0.72, ry - band * 0.13, 0, base + band * 0.25]).fill({
    color: dark,
    alpha: 0.35,
  })
}
