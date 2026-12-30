import type { SheetField, SheetLayout } from '@share/shared/sheet'
import { describe, expect, it } from 'vitest'
import { freeKey, moveFields } from './arrange'

const field = (id: string, x: number, y: number, key = id): SheetField => ({
  id,
  key,
  type: 'text',
  label: id,
  page: 0,
  x,
  y,
  w: 20,
  h: 10,
  editableBy: 'owner',
})
const sheet = (...fields: SheetField[]): SheetLayout => ({
  size: { w: 210, h: 297 },
  pages: 1,
  fields,
})
const spots = (l: SheetLayout) => l.fields.map((f) => [f.x, f.y])

describe('freeKey', () => {
  it('skips used keys and reuses the ones a rename freed', () => {
    expect(freeKey(sheet(field('a', 0, 0, 'select_1')), 'select')).toBe('select_2')
    expect(freeKey(sheet(field('a', 0, 0, 'class')), 'select')).toBe('select_1')
  })

  it('shortens a long stem instead of the number', () => {
    const stem = 'a'.repeat(32)
    const first = freeKey(sheet(field('a', 0, 0, stem)), stem)
    expect(first).toBe(`${'a'.repeat(30)}_1`)
    expect(freeKey(sheet(field('a', 0, 0, first)), stem)).toBe(`${'a'.repeat(30)}_2`)
  })
})

describe('moveFields', () => {
  const layout = sheet(field('a', 10, 10), field('b', 50, 40), field('c', 100, 100))

  it('moves only the given fields', () => {
    expect(spots(moveFields(layout, ['a', 'b'], 5, -3))).toEqual([
      [15, 7],
      [55, 37],
      [100, 100],
    ])
  })

  it('stops at the edges keeping the distances', () => {
    expect(spots(moveFields(layout, ['a', 'b'], -30, -30)).slice(0, 2)).toEqual([
      [0, 0],
      [40, 30],
    ])
    expect(spots(moveFields(layout, ['a', 'b'], 500, 500)).slice(0, 2)).toEqual([
      [150, 257],
      [190, 287],
    ])
  })

  it('returns the same layout when nothing moves', () => {
    expect(moveFields(layout, ['a'], 0, 0)).toBe(layout)
    expect(moveFields(layout, ['gone'], 5, 5)).toBe(layout)
    const corner = sheet(field('a', 0, 0))
    expect(moveFields(corner, ['a'], -5, -5)).toBe(corner)
  })
})
