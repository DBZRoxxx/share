import { describe, expect, it } from 'vitest'
import {
  LIVE_COLS,
  LIVE_MIN_H,
  LIVE_MIN_W,
  LIVE_ROWS,
  LIVE_TILES_MAX,
  clampRect,
  firstFree,
  liveLayoutSchema,
  moveTile,
  placeTiles,
  snapRect,
  trimTiles,
  type LiveTile,
} from './live-layout'

const tile = (key: string, x: number, y: number, w = 8, h = 5): LiveTile => ({ key, x, y, w, h })

describe('snapRect and clampRect', () => {
  it('rounds pixels to the nearest cell', () => {
    expect(snapRect({ x: 53, y: 18, w: 410, h: 255 }, 50)).toEqual({ x: 1, y: 0, w: 8, h: 5 })
  })

  it('keeps tiles on the stage and at least the minimum size', () => {
    expect(clampRect({ x: -3, y: 40, w: 1, h: 1 })).toEqual({
      x: 0,
      y: LIVE_ROWS - LIVE_MIN_H,
      w: LIVE_MIN_W,
      h: LIVE_MIN_H,
    })
    expect(clampRect({ x: 30, y: 0, w: 99, h: 5 })).toEqual({ x: 0, y: 0, w: LIVE_COLS, h: 5 })
  })
})

describe('firstFree', () => {
  it('takes the first gap row by row', () => {
    expect(firstFree([tile('a', 0, 0)], 8, 5)).toEqual({ x: 8, y: 0, w: 8, h: 5 })
  })

  it('falls back to the minimum size, then the corner', () => {
    const big = tile('a', 0, 0, LIVE_COLS, LIVE_ROWS - LIVE_MIN_H)
    expect(firstFree([big], 16, 9)).toEqual({
      x: 0,
      y: LIVE_ROWS - LIVE_MIN_H,
      w: LIVE_MIN_W,
      h: LIVE_MIN_H,
    })
    const full = tile('a', 0, 0, LIVE_COLS, LIVE_ROWS)
    expect(firstFree([full], 8, 5)).toEqual({ x: 0, y: 0, w: LIVE_MIN_W, h: LIVE_MIN_H })
  })
})

describe('placeTiles', () => {
  it('keeps saved places, even of people who left, and seats newcomers in a gap', () => {
    const saved = [tile('gone:camera', 0, 0), tile('me:camera', 8, 0)]
    const placed = placeTiles(saved, ['me:camera', 'new:camera', 'new:screen_share'])
    expect(placed.slice(0, 2)).toEqual(saved)
    expect(placed[2]).toEqual(tile('new:camera', 16, 0))
    // Screens are 16:9 by default.
    expect(placed[3]).toEqual(tile('new:screen_share', 0, 5, 16, 9))
  })
})

describe('moveTile and trimTiles', () => {
  it('puts the moved tile on top', () => {
    const tiles = [tile('a', 0, 0), tile('b', 8, 0)]
    expect(moveTile(tiles, 'a', { x: 2, y: 2, w: 8, h: 5 }).map((t) => t.key)).toEqual(['b', 'a'])
  })

  it('drops the places of absent people first', () => {
    const tiles = Array.from({ length: LIVE_TILES_MAX + 2 }, (_, i) => tile(`p${i}:camera`, 0, 0))
    const trimmed = trimTiles(tiles, ['p0:camera'])
    expect(trimmed).toHaveLength(LIVE_TILES_MAX)
    expect(trimmed[0]!.key).toBe('p0:camera')
    expect(trimmed.some((t) => t.key === 'p1:camera')).toBe(false)
  })
})

describe('liveLayoutSchema', () => {
  it('accepts a layout and refuses tiles off the stage or repeated', () => {
    expect(liveLayoutSchema.safeParse({ live: true, tiles: [tile('a', 0, 0)] }).success).toBe(true)
    expect(liveLayoutSchema.safeParse({ live: true, tiles: [tile('a', 28, 0)] }).success).toBe(
      false,
    )
    expect(
      liveLayoutSchema.safeParse({ live: true, tiles: [tile('a', 0, 0), tile('a', 8, 0)] }).success,
    ).toBe(false)
  })
})
