import { describe, expect, it } from 'vitest'
import { DICE_MAX_PER_TERM, parseDice, rollCommand, rollDice } from './dice'

/** Returns the given values in order (wrapping around). */
const fixed =
  (...values: number[]) =>
  () => {
    const v = values.shift()!
    values.push(v)
    return v
  }

describe('dice', () => {
  it('parses common expressions', () => {
    expect(parseDice('1d20+5')).toEqual({
      terms: [{ dice: 1, sides: 20, keep: undefined, negative: false }],
      modifier: 5,
    })
    expect(parseDice('d8')?.terms[0]).toMatchObject({ dice: 1, sides: 8 })
    expect(parseDice(' 2d6 + 1d4 - 1 ')?.modifier).toBe(-1)
    expect(parseDice('2d20kh1')?.terms[0]?.keep).toEqual({ mode: 'kh', count: 1 })
    expect(parseDice('1D100')?.terms[0]?.sides).toBe(100)
  })

  it('refuses what is not dice', () => {
    for (const v of [
      '',
      '5',
      'd',
      '1d1',
      '1d20++5',
      '1d20 5',
      'abc',
      '2d20kh3',
      `${DICE_MAX_PER_TERM + 1}d6`,
      '1d1001',
      '1d20; drop',
    ]) {
      expect(parseDice(v), v).toBeNull()
    }
  })

  it('rolls and totals with modifiers', () => {
    const roll = rollDice('1d20+5', fixed(17))!
    expect(roll.total).toBe(22)
    expect(roll.expr).toBe('1d20 + 5')
    expect(roll.terms[0]).toMatchObject({ results: [17], kept: [true] })
  })

  it('keeps the highest or lowest', () => {
    const adv = rollDice('2d20kh1', fixed(4, 15))!
    expect(adv.total).toBe(15)
    expect(adv.terms[0]!.kept).toEqual([false, true])
    const dis = rollDice('2d20kl1', fixed(4, 15))!
    expect(dis.total).toBe(4)
  })

  it('subtracts negative terms', () => {
    const roll = rollDice('2d6 - 1d4 + 2', fixed(3, 5, 2))!
    expect(roll.total).toBe(3 + 5 - 2 + 2)
    expect(roll.expr).toBe('2d6 - 1d4 + 2')
  })
})

describe('rollCommand', () => {
  it('reads the dice and the label', () => {
    expect(rollCommand('/r 1d20+5 Ataque')).toEqual({ expr: '1d20+5', label: 'Ataque' })
    expect(rollCommand('/roll 2d6 + 3')).toEqual({ expr: '2d6 + 3', label: null })
    expect(rollCommand('/R d20 Teste de Força')).toEqual({ expr: 'd20', label: 'Teste de Força' })
    expect(rollCommand('/r 1d20 5')).toEqual({ expr: '1d20', label: '5' })
  })

  it('tells commands without dice from other text', () => {
    expect(rollCommand('/r')).toBe('invalid')
    expect(rollCommand('/r ataque')).toBe('invalid')
    expect(rollCommand('/rir')).toBeNull()
    expect(rollCommand('olá /r 1d20')).toBeNull()
  })
})
