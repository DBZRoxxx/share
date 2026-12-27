import { describe, expect, it } from 'vitest'
import { cardPositionAt, cardStyle } from './card-position'

const card = { width: 320, height: 180 }
const view = { width: 1280, height: 800 }

describe('cardPositionAt', () => {
  it('goes from 0 at the top-left (below the title bar) to 1 at the bottom-right', () => {
    expect(cardPositionAt(8, 48, card, view)).toEqual({ x: 0, y: 0 })
    expect(cardPositionAt(1280 - 320 - 8, 800 - 180 - 8, card, view)).toEqual({ x: 1, y: 1 })
  })

  it('keeps the card inside the window and off the title bar', () => {
    expect(cardPositionAt(-500, -500, card, view)).toEqual({ x: 0, y: 0 })
    expect(cardPositionAt(5000, 5000, card, view)).toEqual({ x: 1, y: 1 })
  })

  it('does not divide by zero when the card fills the window', () => {
    expect(cardPositionAt(100, 100, card, { width: 300, height: 200 })).toEqual({ x: 0, y: 0 })
  })
})

describe('cardStyle', () => {
  it('places the card relative to the window and to its own size', () => {
    expect(cardStyle({ x: 1, y: 0.5 })).toMatchObject({
      left: 'calc(8px + 1 * (100vw - 16px))',
      top: 'calc(48px + 0.5 * (100vh - 56px))',
      translate: '-100% -50%',
    })
  })
})
