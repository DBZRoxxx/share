import { rollDice } from '@share/shared/dice'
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

  it('throws explosions, not rerolled dice, showing what they rolled', () => {
    const roll = (expr: string, ...values: number[]) =>
      diceNotation(rollDice(expr, () => values.shift()!))
    expect(roll('2d6x + 1d20r1', 6, 3, 2, 1, 15)).toBe('3d6+1d20@6,2,3,15')
    expect(roll('2d10min3', 1, 7)).toBe('2d10@1,7')
    expect(roll('{1d6, 1d8}kh', 4, 5)).toBe('1d6+1d8@4,5')
    expect(roll('3dc + 4dF', 1, 2, 1, 1, 2, 3, 1)).toBeNull()
  })

  it('leaves out dice it has no shape for', () => {
    expect(diceNotation({ terms: [term(3, [2])], modifier: 0, total: 2 })).toBeNull()
  })
})
