import { diceColorSchema } from '@share/shared/table'
import { describe, expect, it } from 'vitest'
import { contrast, DEFAULT_DICE_COLOR, DICE_COLORS, diceInk } from './dice-color'

describe('diceInk', () => {
  it('is dark on light dice and light on dark ones', () => {
    expect(diceInk(DEFAULT_DICE_COLOR)).toBe('#1a120a')
    expect(diceInk('#ffffff')).toBe('#1a120a')
    expect(diceInk('#000000')).toBe('#ffffff')
    expect(diceInk('#3d4fc4')).toBe('#ffffff')
  })
  it('reads on any color', () => {
    for (let i = 0; i < 0x1000; i++) {
      const color = `#${[...i.toString(16).padStart(3, '0')].map((d) => d + d).join('')}`
      expect(contrast(color, diceInk(color)), color).toBeGreaterThanOrEqual(4)
    }
  })
  it('offers colors the server takes', () => {
    for (const c of DICE_COLORS) expect(diceColorSchema.safeParse(c).success).toBe(true)
  })
})
