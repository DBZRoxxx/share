import type { TemplateData, VttGrid } from './schema'

/**
 * Measuring on a scene: the ruler's distances (with the grid's diagonal rule)
 * and the shapes and cells of areas of effect. Pure, in map pixels.
 */

export interface Point {
  x: number
  y: number
}

const toUnits = (px: number, grid: VttGrid) => (px / grid.size) * grid.distance
export const toPixels = (units: number, grid: VttGrid) => (units / grid.distance) * grid.size

/** The middle of the cell holding a point (the point itself without a grid). */
export function cellCenter(p: Point, grid: VttGrid): Point {
  if (grid.type === 'none') return p
  const s = grid.size
  return {
    x: Math.floor((p.x - grid.offsetX) / s) * s + grid.offsetX + s / 2,
    y: Math.floor((p.y - grid.offsetY) / s) * s + grid.offsetY + s / 2,
  }
}

/**
 * The length of each leg of a path, in scene units. With a grid, legs count
 * cells (diagonals by the grid's rule, the 1-2-1-2 count carrying on from one
 * leg to the next); without one, the straight distance.
 */
export function measurePath(points: readonly Point[], grid: VttGrid): number[] {
  const legs: number[] = []
  let diagonalsSoFar = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    if (grid.type === 'none' || grid.diagonals === 'euclidean') {
      legs.push(round(toUnits(Math.hypot(b.x - a.x, b.y - a.y), grid)))
      continue
    }
    const dc = Math.abs(Math.round((b.x - a.x) / grid.size))
    const dr = Math.abs(Math.round((b.y - a.y) / grid.size))
    const diagonal = Math.min(dc, dr)
    const straight = Math.max(dc, dr) - diagonal
    let cells = straight + diagonal
    if (grid.diagonals === 'alternate') {
      // Every second diagonal counts double, across the whole path.
      cells += Math.floor((diagonalsSoFar + diagonal) / 2) - Math.floor(diagonalsSoFar / 2)
      diagonalsSoFar += diagonal
    }
    legs.push(round(cells * grid.distance))
  }
  return legs
}

const round = (n: number) => Math.round(n * 100) / 100

/** A distance for people: "4,5 m". */
export function formatDistance(units: number, grid: VttGrid): string {
  const n = Number.isInteger(units) ? String(units) : units.toFixed(1).replace('.', ',')
  return grid.units ? `${n} ${grid.units}` : n
}

const rad = (deg: number) => (deg * Math.PI) / 180

/** The outline of an area, in map pixels (a circle comes as its center and radius). */
export function templateShape(
  t: TemplateData,
  grid: VttGrid,
): { kind: 'circle'; x: number; y: number; r: number } | { kind: 'polygon'; points: Point[] } {
  const len = toPixels(t.distance, grid)
  const dir = rad(t.direction)
  const at = (angle: number, r: number): Point => ({
    x: t.x + Math.cos(angle) * r,
    y: t.y + Math.sin(angle) * r,
  })
  switch (t.shape) {
    case 'circle':
      return { kind: 'circle', x: t.x, y: t.y, r: len }
    case 'cone': {
      const half = rad(t.angle) / 2
      const steps = Math.max(4, Math.ceil(t.angle / 6))
      const points: Point[] = [{ x: t.x, y: t.y }]
      for (let i = 0; i <= steps; i++) points.push(at(dir - half + (2 * half * i) / steps, len))
      return { kind: 'polygon', points }
    }
    case 'ray': {
      const w = toPixels(t.width, grid) / 2
      const nx = -Math.sin(dir) * w
      const ny = Math.cos(dir) * w
      const end = at(dir, len)
      return {
        kind: 'polygon',
        points: [
          { x: t.x + nx, y: t.y + ny },
          { x: end.x + nx, y: end.y + ny },
          { x: end.x - nx, y: end.y - ny },
          { x: t.x - nx, y: t.y - ny },
        ],
      }
    }
    case 'rect': {
      // A square of side `distance` from the origin corner, turned by the direction.
      const ux = Math.cos(dir) * len
      const uy = Math.sin(dir) * len
      return {
        kind: 'polygon',
        points: [
          { x: t.x, y: t.y },
          { x: t.x + ux, y: t.y + uy },
          { x: t.x + ux - uy, y: t.y + uy + ux },
          { x: t.x - uy, y: t.y + ux },
        ],
      }
    }
  }
}

function inPolygon(p: Point, poly: readonly Point[]): boolean {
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

const CELLS_MAX = 20_000

/** The grid cells (column, row) whose middle is inside the area. Empty without a grid. */
export function templateCells(t: TemplateData, grid: VttGrid): { col: number; row: number }[] {
  if (grid.type === 'none') return []
  const shape = templateShape(t, grid)
  const box =
    shape.kind === 'circle'
      ? {
          x0: shape.x - shape.r,
          y0: shape.y - shape.r,
          x1: shape.x + shape.r,
          y1: shape.y + shape.r,
        }
      : {
          x0: Math.min(...shape.points.map((p) => p.x)),
          y0: Math.min(...shape.points.map((p) => p.y)),
          x1: Math.max(...shape.points.map((p) => p.x)),
          y1: Math.max(...shape.points.map((p) => p.y)),
        }
  const s = grid.size
  const c0 = Math.floor((box.x0 - grid.offsetX) / s)
  const c1 = Math.floor((box.x1 - grid.offsetX) / s)
  const r0 = Math.floor((box.y0 - grid.offsetY) / s)
  const r1 = Math.floor((box.y1 - grid.offsetY) / s)
  const cells: { col: number; row: number }[] = []
  // A tiny tolerance so cells right on the edge count, as on a printed map.
  const eps = s * 0.01
  for (let col = c0; col <= c1; col++) {
    for (let row = r0; row <= r1; row++) {
      const p = { x: col * s + grid.offsetX + s / 2, y: row * s + grid.offsetY + s / 2 }
      const inside =
        shape.kind === 'circle'
          ? Math.hypot(p.x - shape.x, p.y - shape.y) <= shape.r + eps
          : inPolygon(p, shape.points)
      if (inside) cells.push({ col, row })
      if (cells.length >= CELLS_MAX) return cells
    }
  }
  return cells
}
