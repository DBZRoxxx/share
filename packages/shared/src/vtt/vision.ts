import type { Point } from './measure'
import type { VttItem, VttSceneSettings, WallData, WallSense } from './schema'

/**
 * Line of sight on a scene: what a point sees past the walls (for token
 * vision and for how far a light reaches), and whether a move goes through
 * a wall. Pure, in map pixels.
 */

/** A wall as one sweep sees it. */
export interface SightWall {
  a: Point
  b: Point
  /** `limited`: only the second one along a line of sight blocks it. */
  limited: boolean
}

/** A wall that blocks movement (from one side only, unless `dir` is both). */
export interface MoveWall {
  a: Point
  b: Point
  dir?: WallData['dir']
}

/** A wall of the scene, with what it blocks. */
export interface SceneWall {
  a: Point
  b: Point
  move: boolean
  sight: WallSense
  light: WallSense
  dir: WallData['dir']
  /** For proximity and distance senses, in scene units. */
  threshold: number
}

/**
 * Whether the whole scene counts as lit for sight: no darkness, or global
 * illumination on (and the darkness within its threshold). Otherwise tokens
 * see only where lights reach, or within their darkvision.
 */
export function globallyLit(
  s: Pick<VttSceneSettings, 'darkness' | 'globalLight' | 'globalLightThreshold'>,
): boolean {
  if (s.darkness <= 0) return true
  return s.globalLight && (s.globalLightThreshold === null || s.darkness <= s.globalLightThreshold)
}

/** An open door blocks nothing. */
const isOpen = (w: WallData) => w.door !== 'none' && w.state === 'open'

/** The walls of a scene that block anything now (open doors left out). */
export function wallsOf(items: Iterable<VttItem>): SceneWall[] {
  const walls: SceneWall[] = []
  for (const item of items) {
    if (item.kind !== 'wall') continue
    const w = item.data
    if (isOpen(w)) continue
    walls.push({
      a: { x: w.c[0], y: w.c[1] },
      b: { x: w.c[2], y: w.c[3] },
      move: w.move !== 'none',
      sight: w.sight,
      light: w.light,
      dir: w.dir,
      threshold: w.threshold,
    })
  }
  return walls
}

/** Which side of a wall (from a to b) a point is on: > 0 right, < 0 left (on screen, y down). */
export function sideOf(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}

/** Whether a one-way wall faces a point: it blocks only what comes from its own side. */
export function facesFrom(w: { a: Point; b: Point; dir?: WallData['dir'] }, p: Point): boolean {
  if (!w.dir || w.dir === 'both') return true
  const side = sideOf(w.a, w.b, p)
  return w.dir === 'left' ? side < 0 : side > 0
}

/**
 * The walls that stop sight (or light) from one point: one-way walls facing
 * away and proximity walls close enough are left out. `unit` is how many
 * pixels a scene unit is (for thresholds).
 */
export function blockersFrom(
  walls: readonly SceneWall[],
  sense: 'sight' | 'light',
  origin: Point,
  unit: number,
): SightWall[] {
  const out: SightWall[] = []
  for (const w of walls) {
    const kind = w[sense]
    if (kind === 'none' || !facesFrom(w, origin)) continue
    if (kind === 'proximity' || kind === 'distance') {
      const near = segmentDistance(origin, w.a, w.b) <= w.threshold * unit
      // Proximity: see through it up close. Distance: only from afar.
      if (kind === 'proximity' ? near : !near) continue
    }
    out.push({ a: w.a, b: w.b, limited: kind === 'limited' })
  }
  return out
}

/** The walls that stop tokens. */
export function moveWalls(walls: readonly SceneWall[]): MoveWall[] {
  return walls.filter((w) => w.move).map((w) => ({ a: w.a, b: w.b, dir: w.dir }))
}

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx

/** Where a ray from `o` along (dx, dy) meets segment a–b: the ray's t, or null. */
function rayHit(o: Point, dx: number, dy: number, a: Point, b: Point): number | null {
  const sx = b.x - a.x
  const sy = b.y - a.y
  const denom = cross(dx, dy, sx, sy)
  if (Math.abs(denom) < 1e-12) return null
  const qx = a.x - o.x
  const qy = a.y - o.y
  const t = cross(qx, qy, sx, sy) / denom
  const u = cross(qx, qy, dx, dy) / denom
  return t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? t : null
}

const ARC_STEP = (2 * Math.PI) / 180
const EPS = 1e-4

/**
 * The polygon a point sees: rays to every wall end (and around the circle,
 * so the edge of `radius` is round), each stopped by the first blocking wall
 * or the second limited one. `bounds` keeps it inside the scene. With an
 * `angle` under 360° it is a cone toward `direction` (degrees).
 */
export function visibilityPolygon(
  origin: Point,
  walls: readonly SightWall[],
  radius: number,
  bounds: { width: number; height: number },
  cone?: { angle: number; direction: number },
): Point[] {
  const r = Math.max(1, radius)
  // Only walls that can be reached matter.
  const near = walls.filter((w) => segmentDistance(origin, w.a, w.b) <= r)
  const edges: SightWall[] = [
    { a: { x: 0, y: 0 }, b: { x: bounds.width, y: 0 }, limited: false },
    { a: { x: bounds.width, y: 0 }, b: { x: bounds.width, y: bounds.height }, limited: false },
    { a: { x: bounds.width, y: bounds.height }, b: { x: 0, y: bounds.height }, limited: false },
    { a: { x: 0, y: bounds.height }, b: { x: 0, y: 0 }, limited: false },
  ]
  const all = [...near, ...edges]
  const narrow = cone && cone.angle < 360
  const mid = narrow ? (cone.direction * Math.PI) / 180 : 0
  const half = narrow ? (cone.angle * Math.PI) / 360 : Math.PI
  const inCone = (angle: number) => {
    if (!narrow) return true
    let d = angle - mid
    while (d > Math.PI) d -= 2 * Math.PI
    while (d < -Math.PI) d += 2 * Math.PI
    return Math.abs(d) <= half + 1e-9
  }

  const angles: number[] = []
  for (const w of near) {
    for (const p of [w.a, w.b]) {
      const angle = Math.atan2(p.y - origin.y, p.x - origin.x)
      angles.push(angle - EPS, angle, angle + EPS)
    }
  }
  const from = narrow ? mid - half : -Math.PI
  const to = narrow ? mid + half : Math.PI
  for (let a = from; a < to; a += ARC_STEP) angles.push(a)
  angles.push(to)
  const sorted = angles
    .map((a) => {
      let n = a
      if (narrow) {
        // Keep cone angles continuous around its middle.
        while (n - mid > Math.PI) n -= 2 * Math.PI
        while (n - mid < -Math.PI) n += 2 * Math.PI
      }
      return n
    })
    .filter(inCone)
    .sort((x, y) => x - y)

  const points: Point[] = narrow ? [{ ...origin }] : []
  for (const angle of sorted) {
    const dx = Math.cos(angle)
    const dy = Math.sin(angle)
    const hits: { t: number; limited: boolean }[] = []
    for (const w of all) {
      const t = rayHit(origin, dx, dy, w.a, w.b)
      if (t !== null) hits.push({ t, limited: w.limited })
    }
    hits.sort((p, q) => p.t - q.t)
    let reach = r
    let limitedSeen = 0
    for (const h of hits) {
      if (h.t >= reach) break
      if (h.limited) {
        limitedSeen++
        if (limitedSeen < 2) continue
      }
      reach = h.t
      break
    }
    points.push({ x: origin.x + dx * reach, y: origin.y + dy * reach })
  }
  return points
}

export function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function pointInPolygon(p: Point, poly: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!
    const b = poly[j]!
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside
    }
  }
  return inside
}

/** Whether going straight from one point to another crosses a wall that blocks movement. */
export function moveBlocked(from: Point, to: Point, walls: readonly MoveWall[]): boolean {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (Math.hypot(dx, dy) < 1e-6) return false
  for (const w of walls) {
    const sx = w.b.x - w.a.x
    const sy = w.b.y - w.a.y
    const denom = cross(dx, dy, sx, sy)
    if (Math.abs(denom) < 1e-12) continue
    const qx = w.a.x - from.x
    const qy = w.a.y - from.y
    const t = cross(qx, qy, sx, sy) / denom
    const u = cross(qx, qy, dx, dy) / denom
    if (t > 1e-6 && t <= 1 && u >= 0 && u <= 1 && facesFrom(w, from)) return true
  }
  return false
}
