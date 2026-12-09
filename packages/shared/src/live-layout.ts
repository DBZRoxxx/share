import { z } from 'zod'

/**
 * Modo Live in voice channels: each person pins the call's tiles (cameras,
 * shared screens, the watch party) where they want on their own screen, so a
 * stream always shows everyone in the same place. Tiles snap to an invisible
 * grid of square cells over a 16:9 stage; the layout is saved per person and
 * per channel. Each tile can have its own border color, and the stage can
 * have a wallpaper behind the tiles.
 */

export const LIVE_COLS = 32
export const LIVE_ROWS = 18
export const LIVE_MIN_W = 4
export const LIVE_MIN_H = 3
export const LIVE_TILES_MAX = 64
export const LIVE_KEY_MAX = 120

/** The wallpaper: the app sends it as WebP, at most this long on its longest side. */
export const LIVE_BG_TYPES = ['image/webp', 'image/png', 'image/jpeg'] as const
export const LIVE_BG_MAX_BYTES = 4 * 1024 * 1024
export const LIVE_BG_MAX_SIDE = 2560

export interface LiveRect {
  x: number
  y: number
  w: number
  h: number
}

/** A tile pinned on the stage; `key` is the stage key (`identity:source`, or the watch party). */
export interface LiveTile extends LiveRect {
  key: string
}

/**
 * Someone's Modo Live in one channel. `tiles` go bottom to top: the last one is
 * drawn on top. `borders` maps a tile's key to its border color (`#rrggbb`);
 * apart from the tiles, so moving or resetting them keeps the colors.
 * `background` is the wallpaper's URL, only ever set by the upload route.
 */
export interface LiveLayout {
  live: boolean
  tiles: LiveTile[]
  borders: Record<string, string>
  background: string | null
}

/** What uploading a wallpaper answers. */
export interface LiveBackgroundResponse {
  background: string
}

export const EMPTY_LIVE_LAYOUT: LiveLayout = {
  live: false,
  tiles: [],
  borders: {},
  background: null,
}

const cell = (max: number) => z.number().int().min(0).max(max)
const keySchema = z.string().min(1).max(LIVE_KEY_MAX)

export const hexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/i, 'Cor inválida')

export const liveTileSchema = z
  .object({
    key: keySchema,
    x: cell(LIVE_COLS - LIVE_MIN_W),
    y: cell(LIVE_ROWS - LIVE_MIN_H),
    w: z.number().int().min(LIVE_MIN_W).max(LIVE_COLS),
    h: z.number().int().min(LIVE_MIN_H).max(LIVE_ROWS),
  })
  .refine((t) => t.x + t.w <= LIVE_COLS && t.y + t.h <= LIVE_ROWS, 'Fora do palco')

export const liveLayoutSchema = z.object({
  live: z.boolean(),
  tiles: z
    .array(liveTileSchema)
    .max(LIVE_TILES_MAX)
    .refine((tiles) => new Set(tiles.map((t) => t.key)).size === tiles.length, 'Bloco repetido'),
  borders: z
    .record(keySchema, hexColorSchema)
    .refine((b) => Object.keys(b).length <= LIVE_TILES_MAX, 'Cores demais')
    // Apps from before the colors don't send them: their saves keep the colors.
    .optional(),
})

/** What the app saves with PUT: everything but the wallpaper, which has its own route. */
export type LiveLayoutSave = z.infer<typeof liveLayoutSchema>

/** Default size of a new tile: cameras smaller, screens and the watch party 16:9. */
export function defaultSize(key: string): { w: number; h: number } {
  return key.endsWith(':camera') ? { w: 8, h: 5 } : { w: 16, h: 9 }
}

/** Keeps a rect inside the stage and at least the minimum size. */
export function clampRect(r: LiveRect): LiveRect {
  const w = Math.min(Math.max(Math.round(r.w), LIVE_MIN_W), LIVE_COLS)
  const h = Math.min(Math.max(Math.round(r.h), LIVE_MIN_H), LIVE_ROWS)
  const x = Math.min(Math.max(Math.round(r.x), 0), LIVE_COLS - w)
  const y = Math.min(Math.max(Math.round(r.y), 0), LIVE_ROWS - h)
  return { x, y, w, h }
}

/** A rect in pixels (relative to the stage's corner) snapped to the grid. */
export function snapRect(px: LiveRect, cellSize: number): LiveRect {
  if (cellSize <= 0) return clampRect({ x: 0, y: 0, w: LIVE_MIN_W, h: LIVE_MIN_H })
  return clampRect({
    x: px.x / cellSize,
    y: px.y / cellSize,
    w: px.w / cellSize,
    h: px.h / cellSize,
  })
}

export function overlaps(a: LiveRect, b: LiveRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/**
 * The first place (row by row, left to right) where a w×h tile overlaps none
 * of `occupied`; failing that, the same at the minimum size; failing that,
 * the top left corner.
 */
export function firstFree(occupied: LiveRect[], w: number, h: number): LiveRect {
  for (const size of [clampRect({ x: 0, y: 0, w, h }), { w: LIVE_MIN_W, h: LIVE_MIN_H }]) {
    for (let y = 0; y + size.h <= LIVE_ROWS; y++) {
      for (let x = 0; x + size.w <= LIVE_COLS; x++) {
        const rect = { x, y, w: size.w, h: size.h }
        if (!occupied.some((o) => overlaps(o, rect))) return rect
      }
    }
  }
  return { x: 0, y: 0, w: LIVE_MIN_W, h: LIVE_MIN_H }
}

/**
 * The tiles to draw: saved ones keep their place (and those of people who
 * left keep theirs empty, so nobody moves); tiles without a place take the
 * first free one. Returns every saved tile plus the new ones, in stacking order.
 */
export function placeTiles(saved: LiveTile[], present: string[]): LiveTile[] {
  const tiles = saved.map((t) => ({ ...t }))
  const known = new Set(tiles.map((t) => t.key))
  for (const key of present) {
    if (known.has(key)) continue
    const { w, h } = defaultSize(key)
    tiles.push({ key, ...firstFree(tiles, w, h) })
    known.add(key)
  }
  return tiles
}

/**
 * Keeps a layout under LIVE_TILES_MAX: the places of people who are not in
 * the call go first, starting from the bottom of the stack.
 */
export function trimTiles(tiles: LiveTile[], present: Iterable<string>): LiveTile[] {
  const here = new Set(present)
  let extra = tiles.length - LIVE_TILES_MAX
  if (extra <= 0) return tiles
  const kept = tiles.filter((t) => here.has(t.key) || extra-- <= 0)
  return kept.slice(-LIVE_TILES_MAX)
}

/** Moves (or resizes) a tile and puts it on top of the others. */
export function moveTile(tiles: LiveTile[], key: string, rect: LiveRect): LiveTile[] {
  return [...tiles.filter((t) => t.key !== key), { key, ...clampRect(rect) }]
}

/**
 * Sets (or, with `null`, removes) a tile's border color. Keeps the map under
 * LIVE_TILES_MAX: the colors of people not in the call go first.
 */
export function setBorder(
  borders: Record<string, string>,
  key: string,
  color: string | null,
  present: Iterable<string>,
): Record<string, string> {
  const next = { ...borders }
  delete next[key]
  if (color === null) return next
  next[key] = color.toLowerCase()
  const keys = Object.keys(next)
  let extra = keys.length - LIVE_TILES_MAX
  if (extra <= 0) return next
  const here = new Set(present)
  here.add(key)
  for (const k of keys) {
    if (extra <= 0) break
    if (!here.has(k)) {
      delete next[k]
      extra--
    }
  }
  // Everyone is here and still too many: drop the oldest ones.
  for (const k of Object.keys(next)) {
    if (extra <= 0) break
    if (k !== key) {
      delete next[k]
      extra--
    }
  }
  return next
}
