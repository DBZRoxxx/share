import { describe, expect, it } from 'vitest'
import {
  canUseDoor,
  convertDungeonAlchemist,
  globallyLit,
  moveBlocked,
  opProblem,
  blockersFrom,
  moveWalls,
  pointInPolygon,
  visibilityPolygon,
  wallDataSchema,
  wallsOf,
  tokenDataSchema,
  type VttItem,
  type WallData,
} from './index'

const bounds = { width: 1000, height: 1000 }
let n = 0
const wall = (c: [number, number, number, number], over: Partial<WallData> = {}): VttItem => ({
  id: `d0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  kind: 'wall',
  data: wallDataSchema.parse({ c, ...over }),
  hidden: false,
  ownerId: null,
  seq: 1,
})

/** A wall across the map at x = 500. */
const divider = (over: Partial<WallData> = {}) => wall([500, 0, 500, 1000], over)
const sees = (
  items: VttItem[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  sense: 'sight' | 'light' = 'sight',
) =>
  pointInPolygon(
    to,
    visibilityPolygon(from, blockersFrom(wallsOf(items), sense, from, 20), 5000, bounds),
  )

describe('visibilityPolygon', () => {
  it('sees everything in an open room', () => {
    expect(sees([], { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(true)
  })

  it('stops at a wall', () => {
    expect(sees([divider()], { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(false)
    expect(sees([divider()], { x: 100, y: 500 }, { x: 400, y: 100 })).toBe(true)
  })

  it('sees through windows and open doors, not closed ones', () => {
    expect(sees([divider({ sight: 'none' })], { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(true)
    expect(
      sees([divider({ door: 'door', state: 'open' })], { x: 100, y: 500 }, { x: 900, y: 500 }),
    ).toBe(true)
    expect(sees([divider({ door: 'door' })], { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(false)
  })

  it('lets the first limited wall pass and stops at the second', () => {
    const one = [wall([500, 0, 500, 1000], { sight: 'limited' })]
    const two = [...one, wall([700, 0, 700, 1000], { sight: 'limited' })]
    expect(sees(one, { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(true)
    expect(sees(two, { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(false)
    expect(sees(two, { x: 100, y: 500 }, { x: 600, y: 500 })).toBe(true)
  })

  it('reaches only as far as the radius', () => {
    const poly = visibilityPolygon({ x: 500, y: 500 }, [], 200, bounds)
    expect(pointInPolygon({ x: 650, y: 500 }, poly)).toBe(true)
    expect(pointInPolygon({ x: 750, y: 500 }, poly)).toBe(false)
  })

  it('sets sight and light apart', () => {
    const glass = [divider({ sight: 'none', light: 'normal' })]
    expect(sees(glass, { x: 100, y: 500 }, { x: 900, y: 500 }, 'sight')).toBe(true)
    expect(sees(glass, { x: 100, y: 500 }, { x: 900, y: 500 }, 'light')).toBe(false)
  })

  it('blocks one-way walls from one side only', () => {
    // From (500, 0) down to (500, 1000): its left, on screen, is the east.
    const oneWay = [divider({ dir: 'left' })]
    expect(sees(oneWay, { x: 900, y: 500 }, { x: 100, y: 500 })).toBe(false)
    expect(sees(oneWay, { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(true)
    const walls = moveWalls(wallsOf(oneWay))
    expect(moveBlocked({ x: 900, y: 500 }, { x: 100, y: 500 }, walls)).toBe(true)
    expect(moveBlocked({ x: 100, y: 500 }, { x: 900, y: 500 }, walls)).toBe(false)
  })

  it('sees through proximity walls only up close, and distance walls only from afar', () => {
    // 20 px a unit: a threshold of 10 is 200 px.
    const window = [divider({ sight: 'proximity', threshold: 10 })]
    expect(sees(window, { x: 400, y: 500 }, { x: 900, y: 500 })).toBe(true)
    expect(sees(window, { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(false)
    const far = [divider({ sight: 'distance', threshold: 10 })]
    expect(sees(far, { x: 400, y: 500 }, { x: 900, y: 500 })).toBe(false)
    expect(sees(far, { x: 100, y: 500 }, { x: 900, y: 500 })).toBe(true)
  })

  it('reads walls saved before sight and light were set apart', () => {
    const old = wallDataSchema.parse({ c: [0, 0, 1, 1], move: false, sight: 'block' })
    expect(old).toMatchObject({ move: 'none', sight: 'normal', light: 'normal', dir: 'both' })
    const window = wallDataSchema.parse({ c: [0, 0, 1, 1], move: true, sight: 'none' })
    expect(window).toMatchObject({ move: 'normal', sight: 'none', light: 'none' })
  })

  it('lights a cone toward its direction', () => {
    const poly = visibilityPolygon({ x: 500, y: 500 }, [], 400, bounds, { angle: 90, direction: 0 })
    expect(pointInPolygon({ x: 800, y: 500 }, poly)).toBe(true)
    expect(pointInPolygon({ x: 200, y: 500 }, poly)).toBe(false)
  })
})

describe('tokens', () => {
  it('reads tokens saved before vision range, angle and light settings', () => {
    const old = tokenDataSchema.parse({
      assetId: null,
      x: 0,
      y: 0,
      vision: { enabled: true, darkvision: 18 },
      light: { bright: 6, dim: 12, color: '#ff0000' },
    })
    expect(old.vision).toEqual({ enabled: true, range: 18, angle: 360, mode: 'darkvision' })
    expect(old.light).toMatchObject({ bright: 6, dim: 12, color: '#ff0000', luminosity: 0.5 })
    expect(old.faceCursor).toBe(true)
    const bare = tokenDataSchema.parse({ assetId: null, x: 0, y: 0 })
    expect(bare.vision.mode).toBe('basic')
    expect(bare.light).toMatchObject({ bright: 0, dim: 0 })
  })

  it('lets a player turn their own token', () => {
    const ANA = { userId: 'a0000000-0000-4000-8000-000000000002', gm: false }
    const token: VttItem = {
      id: 'b0000000-0000-4000-8000-000000000009',
      kind: 'token',
      data: tokenDataSchema.parse({ assetId: null, x: 0, y: 0, owners: [ANA.userId] }),
      hidden: false,
      ownerId: null,
      seq: 1,
    }
    const turn = {
      type: 'upsert' as const,
      opId: 'r',
      item: {
        id: token.id,
        kind: 'token' as const,
        hidden: false,
        data: { ...token.data, rotation: 135 },
      },
    }
    expect(opProblem(ANA, token, turn)).toBeNull()
    const noTurning = {
      ...turn,
      item: { ...turn.item, data: { ...token.data, faceCursor: false } },
    }
    expect(opProblem(ANA, token, noTurning)).toBeNull()
    const grow = { ...turn, item: { ...turn.item, data: { ...token.data, w: 3 } } }
    expect(opProblem(ANA, token, grow)).toMatch(/mover e girar/)
  })
})

describe('globallyLit', () => {
  const at = (darkness: number, globalLight: boolean, globalLightThreshold: number | null = null) =>
    globallyLit({ darkness, globalLight, globalLightThreshold })

  it('lights all with no darkness or with global illumination', () => {
    expect(at(0, false)).toBe(true)
    expect(at(0.8, true)).toBe(true)
    expect(at(0.8, false)).toBe(false)
  })

  it('stops global illumination past its threshold', () => {
    expect(at(0.4, true, 0.5)).toBe(true)
    expect(at(0.6, true, 0.5)).toBe(false)
  })
})

describe('moving through walls', () => {
  it('blocks walls and windows, not open doors', () => {
    const go = (w: VttItem) =>
      moveBlocked({ x: 100, y: 500 }, { x: 900, y: 500 }, moveWalls(wallsOf([w])))
    expect(go(divider())).toBe(true)
    expect(go(divider({ sight: 'none' }))).toBe(true)
    expect(go(divider({ door: 'door', state: 'open' }))).toBe(false)
    expect(go(divider({ move: 'none' }))).toBe(false)
  })

  it('refuses a player moving their token through a wall', () => {
    const ANA = { userId: 'a0000000-0000-4000-8000-000000000002', gm: false }
    const token: VttItem = {
      id: 'b0000000-0000-4000-8000-000000000001',
      kind: 'token',
      data: tokenDataSchema.parse({ assetId: null, x: 100, y: 450, owners: [ANA.userId] }),
      hidden: false,
      ownerId: null,
      seq: 1,
    }
    const move = (x: number) => ({
      type: 'upsert' as const,
      opId: 'm',
      item: { id: token.id, kind: 'token' as const, hidden: false, data: { ...token.data, x } },
    })
    const context = { walls: moveWalls(wallsOf([divider()])), cell: 100 }
    expect(opProblem(ANA, token, move(800), context)).toMatch(/parede/)
    expect(opProblem(ANA, token, move(300), context)).toBeNull()
  })
})

describe('doors', () => {
  const ANA = { userId: 'a0000000-0000-4000-8000-000000000002', gm: false }
  const toggle = (w: VttItem, state: WallData['state']) => ({
    type: 'upsert' as const,
    opId: 't',
    item: {
      id: w.id,
      kind: 'wall' as const,
      hidden: false,
      data: { ...(w.data as WallData), state },
    },
  })

  it('lets players open and close doors, not locked or secret ones, nor walls', () => {
    const door = divider({ door: 'door' })
    expect(opProblem(ANA, door, toggle(door, 'open'))).toBeNull()
    expect(opProblem(ANA, door, toggle(door, 'locked'))).toMatch(/abrir e fechar/)
    const locked = divider({ door: 'door', state: 'locked' })
    expect(opProblem(ANA, locked, toggle(locked, 'open'))).toMatch(/trancada/)
    const secret = divider({ door: 'secret' })
    expect(canUseDoor(ANA, secret)).toBe(false)
    expect(opProblem(ANA, divider(), toggle(divider(), 'open'))).toMatch(/Mestre/)
  })
})

describe('convertDungeonAlchemist', () => {
  const file = {
    name: 'Kendo Shop',
    width: 2100,
    height: 2100,
    grid: 150,
    shiftX: 0,
    shiftY: 0,
    gridDistance: 5.0,
    gridUnits: 'ft',
    padding: 0.0,
    gridColor: '#000000',
    gridAlpha: 0.2,
    globalLight: true,
    darkness: 0.6,
    lights: [{ x: 1133, y: 297, dim: 45.0, bright: 22.5, tintColor: '#FFAD00', tintAlpha: 0.0 }],
    walls: [
      { c: [1554, 713, 1554, 41], move: 1, sense: 1, sound: 1, door: 0 },
      { c: [1386, 41, 1554, 41], move: 1, sense: 0, sound: 1, door: 0 },
      { c: [100, 100, 250, 100], move: 1, sense: 1, sound: 1, door: 1 },
      { c: [300, 100, 300, 100], move: 1, sense: 1, sound: 1, door: 0 },
    ],
    img: null,
    foreground: null,
  }

  it('reads the scene, walls, windows, doors and lights', () => {
    const scene = convertDungeonAlchemist(file)
    expect(scene).toMatchObject({ name: 'Kendo Shop', width: 2100, height: 2100 })
    expect(scene.grid).toMatchObject({ size: 150, distance: 5, units: 'ft', alpha: 0.2 })
    expect(scene.settings).toMatchObject({
      darkness: 0.6,
      globalLight: true,
      tokenVision: true,
      fog: true,
    })
    expect(scene.walls.map((w) => [w.sight, w.light, w.door])).toEqual([
      ['normal', 'normal', 'none'],
      ['none', 'none', 'none'],
      ['normal', 'normal', 'door'],
    ])
    expect(scene.lights[0]).toMatchObject({
      x: 1133,
      y: 297,
      bright: 22.5,
      dim: 45,
      color: '#ffad00',
    })
    expect(scene.lights[0]!.intensity).toBeGreaterThan(0)
  })

  it('refuses something that is not a scene', () => {
    expect(() => convertDungeonAlchemist({ hello: 'world' })).toThrow()
  })
})
