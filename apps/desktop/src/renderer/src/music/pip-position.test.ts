import { describe, expect, it } from 'vitest'
import { pipPositionAt, pipStyle } from './pip-position'

const card = { width: 320, height: 180 }
const view = { width: 1280, height: 800 }

describe('pipPositionAt', () => {
  it('goes from 0 at the top-left (below the title bar) to 1 at the bottom-right', () => {
    expect(pipPositionAt(8, 48, card, view)).toEqual({ x: 0, y: 0 })
    expect(pipPositionAt(1280 - 320 - 8, 800 - 180 - 8, card, view)).toEqual({ x: 1, y: 1 })
  })

  it('keeps the card inside the window and off the title bar', () => {
    expect(pipPositionAt(-500, -500, card, view)).toEqual({ x: 0, y: 0 })
    expect(pipPositionAt(5000, 5000, card, view)).toEqual({ x: 1, y: 1 })
  })

  it('does not divide by zero when the card fills the window', () => {
    expect(pipPositionAt(100, 100, card, { width: 300, height: 200 })).toEqual({ x: 0, y: 0 })
  })
})

describe('pipStyle', () => {
  it('places the card relative to the window', () => {
    expect(pipStyle({ x: 1, y: 0.5 }, card)).toMatchObject({
      left: 'calc(8px + 1 * (100vw - 336px))',
      top: 'calc(48px + 0.5 * (100vh - 236px))',
    })
  })
})
