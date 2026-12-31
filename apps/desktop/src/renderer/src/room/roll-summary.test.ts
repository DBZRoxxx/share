import { rollDice } from '@share/shared/dice'
import { describe, expect, it } from 'vitest'
import { rollDetail, rollKind, rollSummary, rollTags } from './roll-summary'

const roll = (expr: string, ...values: number[]) =>
  rollDice(expr, () => {
    const v = values.shift()!
    values.push(v)
    return v
  })
const says = (expr: string, ...values: number[]) => rollSummary(roll(expr, ...values)).text
const tags = (expr: string, ...values: number[]) => {
  const part = roll(expr, ...values).detail.parts[0]!
  return part.t === 'dice' || part.t === 'pool' ? rollTags(part).map((t) => t.text) : []
}

describe('rollSummary', () => {
  it('puts what matters first', () => {
    expect(says('1d20 + 5', 12)).toBe('17')
    expect(says('1d6 / 4', 5)).toBe('1,25')
    expect(says('1d6 - 10', 5)).toBe('−5')
    expect(says('3d10cs>=8', 8, 9, 10)).toBe('3 sucessos')
    expect(says('3d10cs>=8 + 1', 1, 2, 3)).toBe('1 sucesso')
    expect(says('3d10cf1', 1, 1, 3)).toBe('2 falhas')
    expect(says('2d6even', 2, 3)).toBe('1 sucesso')
    expect(says('{2d6, 1d8}cs>5', 3, 4, 2)).toBe('1 sucesso')
    expect(says('3dc', 2, 1, 2)).toBe('2 caras')
    expect(says('3dcc0', 2, 1, 2)).toBe('1 coroa')
    // Successes and a sum do not mix into one word.
    expect(says('2d6cs6 + 1d8', 6, 1, 5)).toBe('6')
    expect(says('2d6cs6 * 2', 6, 1)).toBe('2')
  })

  it('says by how much it passed', () => {
    expect(says('3d6ms10', 4, 5, 4)).toBe('Passou por 3')
    expect(says('3d6ms10', 4, 5, 1)).toBe('Passou no limite')
    expect(says('3d6ms10', 1, 2, 4)).toBe('Faltou 3')
    expect(says('3d6ms<10', 1, 2, 4)).toBe('Passou por 3')
    expect(says('3d6ms>10', 4, 5, 1)).toBe('Não passou: empatou')
  })

  it('is green for successes and red without them', () => {
    const tone = (expr: string, ...v: number[]) => rollSummary(roll(expr, ...v)).tone
    expect(tone('2d6cs6', 6, 1)).toBe('success')
    expect(tone('2d6cs6', 2, 1)).toBe('failure')
    expect(tone('2d6cs6df1', 1, 1)).toBe('failure')
    expect(tone('2d6cf1', 1, 1)).toBe('failure')
    expect(tone('2d6cf1', 2, 2)).toBe('plain')
    expect(tone('2d6', 2, 2)).toBe('plain')
  })

  it('reads rolls from before the detail', () => {
    const old = {
      terms: [
        { dice: 2, sides: 20, results: [4, 15], kept: [false, true], negative: false },
        { dice: 1, sides: 4, results: [3], kept: [true], negative: true },
      ],
      modifier: -2,
      total: 10,
    }
    expect(rollSummary(old).text).toBe('10')
    expect(
      rollDetail(old).parts.map((p) => (p.t === 'dice' || p.t === 'pool' ? p.total : p.v)),
    ).toEqual([15, '-', 3, '-', 2])
  })
})

describe('rollKind', () => {
  it('has a face for each kind of roll', () => {
    for (const [expr, kind] of [
      ['1d20+5', 'sum'],
      ['3d10kh', 'keep'],
      ['3d6x', 'explode'],
      ['3d6r1', 'reroll'],
      ['3d6min2', 'clamp'],
      ['5d10r<8x10cs>=8', 'count'],
      ['3d6ms10', 'margin'],
      ['{1d6,1d8}kh', 'pool'],
      ['3dc', 'coin'],
      ['4dF', 'fate'],
    ] as const) {
      expect(rollKind(roll(expr, 2, 3).detail), expr).toBe(kind)
    }
  })
})

describe('rollTags', () => {
  it('tells what each modifier did, in order', () => {
    expect(tags('3d10kh', 1, 2, 3)).toEqual(['Maior de 3'])
    expect(tags('4d6dl', 1, 2, 3, 4)).toEqual(['Sem o menor'])
    expect(tags('2d6x', 6, 2, 3)).toEqual(['Explodiu 1×'])
    expect(tags('2d6x', 1, 2)).toEqual(['Explode com 6'])
    expect(tags('2d10r<8x10cs>=8', 3, 10, 9, 8)).toEqual([
      'Rerrolou 1×',
      'Explodiu 1×',
      'Sucesso com ≥ 8',
    ])
    expect(tags('4d6cs6df1', 6, 6, 1, 3)).toEqual([
      'Sucesso com 6',
      'Falha com 1: −1',
      '2 sucessos − 1 falha',
    ])
    expect(tags('3d6ms10', 4, 5, 4)).toEqual(['13 contra 10'])
    expect(tags('{4d6, 3d8}kh', 1)).toEqual(['Maior de 2'])
  })
})
