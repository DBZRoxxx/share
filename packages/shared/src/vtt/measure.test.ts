import { describe, expect, it } from 'vitest'
import {
  canDrag,
  canEdit,
  cellCenter,
  drawingDataSchema,
  formatDistance,
  gridSchema,
  measurePath,
  opProblem,
  templateCells,
  templateDataSchema,
  type VttItem,
} from './index'

const grid = gridSchema.parse({ size: 100, distance: 1.5, units: 'm' })
const p = (col: number, row: number) => ({ x: col * 100 + 50, y: row * 100 + 50 })

describe('measurePath', () => {
  it('counts straight cells', () => {
    expect(measurePath([p(0, 0), p(4, 0)], grid)).toEqual([6])
  })

  it('counts a diagonal as one cell with the equal rule', () => {
    expect(measurePath([p(0, 0), p(3, 3)], grid)).toEqual([4.5])
  })

  it('counts every second diagonal twice with the alternate rule, across legs', () => {
    const alt = { ...grid, diagonals: 'alternate' as const, distance: 5, units: 'ft' }
    // 3 diagonals: 1 + 2 + 1 = 4 cells = 20 ft.
    expect(measurePath([p(0, 0), p(3, 3)], alt)).toEqual([20])
    // 1 diagonal then 2 more: 5, then 10 + 5.
    expect(measurePath([p(0, 0), p(1, 1), p(3, 3)], alt)).toEqual([5, 15])
  })

  it('uses the straight distance euclidean or without a grid', () => {
    expect(measurePath([p(0, 0), p(3, 4)], { ...grid, diagonals: 'euclidean' })).toEqual([7.5])
    expect(
      measurePath(
        [
          { x: 0, y: 0 },
          { x: 300, y: 400 },
        ],
        { ...grid, type: 'none' },
      ),
    ).toEqual([7.5])
  })

  it('formats for people', () => {
    expect(formatDistance(4.5, grid)).toBe('4,5 m')
    expect(formatDistance(30, { ...grid, units: 'ft' })).toBe('30 ft')
  })

  it('finds cell centers', () => {
    expect(cellCenter({ x: 130, y: 260 }, grid)).toEqual({ x: 150, y: 250 })
  })
})

describe('templateCells', () => {
  const t = (over: Record<string, unknown>) =>
    templateDataSchema.parse({ shape: 'circle', x: 500, y: 500, distance: 1.5, ...over })

  it('takes the cells inside a circle', () => {
    // Radius one cell from a grid corner: the four cells around it.
    expect(templateCells(t({}), grid)).toHaveLength(4)
  })

  it('takes a line of cells', () => {
    const cells = templateCells(t({ shape: 'ray', x: 0, y: 550, distance: 6, width: 1.5 }), grid)
    expect(cells.map((c) => c.col)).toEqual([0, 1, 2, 3])
    expect(new Set(cells.map((c) => c.row))).toEqual(new Set([5]))
  })

  it('takes a cone pointing right', () => {
    const cells = templateCells(t({ shape: 'cone', distance: 4.5, direction: 0 }), grid)
    expect(cells.length).toBeGreaterThan(2)
    expect(cells.every((c) => c.col >= 5)).toBe(true)
  })

  it('takes a square from its corner', () => {
    expect(templateCells(t({ shape: 'rect', distance: 3 }), grid)).toHaveLength(4)
  })

  it('takes nothing without a grid', () => {
    expect(templateCells(t({}), { ...grid, type: 'none' })).toEqual([])
  })
})

describe('drawings and areas: who may change them', () => {
  const ANA = { userId: 'a0000000-0000-4000-8000-000000000002', gm: false }
  const BIA = { userId: 'a0000000-0000-4000-8000-000000000003', gm: false }
  const drawing: VttItem = {
    id: 'c0000000-0000-4000-8000-000000000001',
    kind: 'drawing',
    data: drawingDataSchema.parse({ shape: 'rect', x: 0, y: 0, w: 100, h: 100 }),
    hidden: false,
    ownerId: ANA.userId,
    seq: 1,
  }
  const upsert = (hidden = false) => ({
    type: 'upsert' as const,
    opId: 'o',
    item: { id: drawing.id, kind: 'drawing' as const, data: { ...drawing.data, x: 50 }, hidden },
  })

  it('lets players draw and change their own drawings only', () => {
    expect(
      opProblem(BIA, null, {
        ...upsert(),
        item: { ...upsert().item, id: 'c0000000-0000-4000-8000-000000000009' },
      }),
    ).toBeNull()
    expect(opProblem(ANA, drawing, upsert())).toBeNull()
    expect(opProblem(BIA, drawing, upsert())).toMatch(/não é seu/)
    expect(opProblem(BIA, drawing, { type: 'delete', opId: 'd', id: drawing.id })).toMatch(
      /não é seu/,
    )
    expect(canEdit(ANA, drawing)).toBe(true)
    expect(canDrag(BIA, drawing)).toBe(false)
  })

  it('keeps hiding things to the Mestre', () => {
    expect(opProblem(ANA, drawing, upsert(true))).toMatch(/esconde/)
  })
})
