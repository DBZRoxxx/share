import { describe, expect, it } from 'vitest'
import { diceNotation } from './dice-notation'

const term = (sides: number, results: number[]) => ({
  dice: results.length,
  sides,
  results,
  kept: results.map(() => true),
  negative: false,
})

describe('diceNotation', () => {
  it('lands the dice on the server result', () => {
    expect(diceNotation({ terms: [term(20, [14, 3]), term(6, [5])], modifier: 2, total: 24 })).toBe(
      '2d20+1d6@14,3,5',
    )
  })

  it('rolls a d100 as tens and units', () => {
    expect(diceNotation({ terms: [term(100, [57, 100, 10])], modifier: 0, total: 0 })).toBe(
      '3d100+3d10@50,100,10,7,10,10',
    )
  })

  it('leaves out dice it has no shape for', () => {
    expect(diceNotation({ terms: [term(3, [2])], modifier: 0, total: 2 })).toBeNull()
  })
})
