import { describe, expect, it } from 'vitest'
import { stackText } from './stack-text'

describe('stackText', () => {
  it('keeps the sizes when the box has room', () => {
    expect(stackText(9, 14, 40)).toMatchObject({ label: 9, text: 14 })
    expect(stackText(0, 14, 21)).toMatchObject({ label: 0, text: 14 })
  })

  it('tightens the lines, then shrinks the text, then both', () => {
    expect(stackText(9, 14, 27)).toMatchObject({ label: 9, text: 14 })
    const smaller = stackText(9, 14, 22)
    expect(smaller.label).toBe(9)
    expect(smaller.text).toBeGreaterThan(9)
    expect(smaller.text).toBeLessThan(14)
    const both = stackText(9, 14, 12)
    expect(both.label).toBeLessThan(9)
    expect(both.text).toBeCloseTo(both.label)
  })

  it('never takes more than the box', () => {
    for (const [label, text] of [
      [9, 14],
      [9, 6],
      [0, 14],
    ] as const) {
      for (let room = 0; room < 45; room++) {
        const s = stackText(label, text, room)
        expect(s.labelHeight + s.textHeight, `${label} ${text} ${room}`).toBeLessThanOrEqual(
          room + 1e-9,
        )
      }
    }
  })
})
