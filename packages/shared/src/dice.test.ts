import { describe, expect, it } from 'vitest'
import { parseChatEvent } from './chat-protocol'
import {
  DICE_EXPR_MAX,
  DICE_MAX_EXTRA,
  DICE_MAX_PER_TERM,
  diceProblem,
  formatDice,
  parseDice,
  rollCommand,
  rollDice,
  type RolledDice,
  type RolledPool,
} from './dice'

/** Returns the given values in order (wrapping around). */
const fixed =
  (...values: number[]) =>
  () => {
    const v = values.shift()!
    values.push(v)
    return v
  }

/** The total of a roll whose dice come out as `values`. */
const total = (expr: string, ...values: number[]) => rollDice(expr, fixed(...values)).detail.total
const first = (expr: string, ...values: number[]) =>
  rollDice(expr, fixed(...values)).detail.parts[0] as RolledDice

describe('dice', () => {
  it('tidies common expressions', () => {
    const tidy = (v: string) => formatDice(parseDice(v)!)
    expect(tidy('1d20+5')).toBe('1d20 + 5')
    expect(tidy('d8')).toBe('1d8')
    expect(tidy(' 2D6 + 1d4 - 1 ')).toBe('2d6 + 1d4 - 1')
    expect(tidy('5d10r<8X10CS>=8')).toBe('5d10r<8x10cs>=8')
    expect(tidy('{4d6,3d8}kh+floor((1d12)/3)')).toBe('{4d6, 3d8}kh + floor((1d12) / 3)')
    expect(tidy('4df')).toBe('4dF')
    expect(tidy('2d6[fogo]+3[força]')).toBe('2d6[fogo] + 3[força]')
  })

  it('says what is wrong with what is not dice', () => {
    for (const [v, why] of [
      ['', 'Escreva'],
      ['5', 'Falta um dado'],
      ['d', 'Não entendi “d”'],
      ['1d1', 'lados'],
      ['1d1001', 'lados'],
      ['0d6', 'Quantidade'],
      ['1d20++5', '“+5”'],
      ['1d20 5', '“5”'],
      ['1d20+', 'incompleta'],
      ['abc', '“abc”'],
      ['3d10zz', 'modificador “zz”'],
      ['3d6ms', '“ms” precisa'],
      ['3d6cs>', 'depois de “cs>”'],
      ['4dfx', 'não vale para dados Fate'],
      ['{2d6,1d8}x', 'não vale para conjuntos'],
      ['(1d6', 'Falta fechar “)”'],
      ['{1d6,2d8', 'Falta fechar “}”'],
      [`${DICE_MAX_PER_TERM + 1}d6`, 'No máximo 50 dados'],
      [Array(11).fill('1d6').join('+'), 'No máximo 10'],
      ['1d6' + '+1'.repeat(DICE_EXPR_MAX / 2), 'caracteres'],
      ['('.repeat(30) + '1d6' + ')'.repeat(30), 'Parênteses demais'],
      ['1d20; drop', '“;”'],
      ['constructor(1d6)', 'Não entendi'],
    ] as const) {
      expect(parseDice(v), v).toBeNull()
      expect(diceProblem(v), v).toContain(why)
    }
  })

  it('totals with modifiers, precedence and functions', () => {
    const roll = rollDice('1d20+5', fixed(17))
    expect(roll).toMatchObject({ total: 22, expr: '1d20 + 5', modifier: 5 })
    expect(roll.terms[0]).toMatchObject({ results: [17], kept: [true] })
    expect(total('2d6 - 1d4 + 2', 3, 5, 2)).toBe(8)
    expect(total('1d20 / 2 + 10', 7)).toBe(13.5)
    expect(total('1d100 * 2 / 1d4', 50, 3)).toBe(33.33)
    expect(total('(1d8+4) * 2', 5)).toBe(18)
    expect(total('floor(1d12/3)', 8)).toBe(2)
    expect(total('ceil(1d12/3)', 8)).toBe(3)
    expect(total('round(1d12/3)', 8)).toBe(3)
    expect(total('abs(5d6 - 20)', 1)).toBe(15)
    expect(total('max(1d6, 1d8, 3)', 2, 7)).toBe(7)
    expect(total('1d20 + -2', 9)).toBe(7)
    expect(() => total('1d6 / (1d4 - 1)', 3, 1)).toThrow('divide por zero')
  })

  it('keeps and drops', () => {
    expect(total('3d10kh', 4, 9, 2)).toBe(9)
    expect(first('3d10kh', 4, 9, 2).dice.map((d) => !!d.out)).toEqual([true, false, true])
    expect(total('3d10k', 4, 9, 2)).toBe(9)
    expect(total('4d6k3', 4, 1, 2, 6)).toBe(12)
    expect(total('2d20kh + 2', 4, 15)).toBe(17)
    expect(total('3d10kl', 4, 9, 2)).toBe(2)
    expect(total('4d6kl3', 4, 1, 2, 6)).toBe(7)
    expect(total('3d6d', 4, 1, 2)).toBe(6)
    expect(total('4d10d2', 4, 9, 2, 7)).toBe(16)
    expect(total('3d6dh', 4, 1, 2)).toBe(3)
    // Fewer dice than asked for: all of them.
    expect(total('2d20kh3', 4, 15)).toBe(19)
    expect(rollDice('2d20kh1', fixed(4, 15)).terms[0]!.kept).toEqual([false, true])
  })

  it('rerolls', () => {
    expect(total('1d10r1', 1, 7)).toBe(7)
    expect(total('1d10r', 1, 7)).toBe(7)
    // Once, even when the new one is worse.
    expect(total('1d20r<10', 9, 2, 20)).toBe(2)
    expect(total('1d20rr<3', 1, 2, 2, 14)).toBe(14)
    expect(first('1d20rr<=2', 1, 2, 5).dice).toEqual([
      { v: 1, out: 'reroll' },
      { v: 2, out: 'reroll' },
      { v: 5 },
    ])
    // The second condition's dice are not checked against the first.
    expect(total('1d20rr=1rr=2', 2, 1)).toBe(1)
  })

  it('explodes', () => {
    expect(total('2d10x10', 10, 10, 3, 5)).toBe(28)
    expect(first('2d6x', 6, 2, 4).dice).toEqual([
      { v: 6, boom: true },
      { v: 4, extra: true },
      { v: 2 },
    ])
    expect(total('1d10xo10', 10, 10, 9)).toBe(20)
    expect(total('1d10x1=10', 10, 10, 9)).toBe(20)
    expect(total('1d10x2>=9', 10, 9, 10, 8)).toBe(29)
    // Without an operator the number is the face: explode on each 3.
    expect(total('1d6x3', 3, 3, 3, 1)).toBe(10)
    expect(total('1d20x<10kh', 4, 8, 15)).toBe(15)
  })

  it('stops an endless roll', () => {
    for (const expr of ['1d6rr<=6', '1d6x<=6']) {
      const { detail } = rollDice(expr, fixed(3))
      expect(detail.capped, expr).toBe(true)
      expect((detail.parts[0] as RolledDice).dice).toHaveLength(DICE_MAX_EXTRA + 1)
    }
    expect(rollDice('10d6x', fixed(2)).detail.capped).toBeUndefined()
  })

  it('replaces with a minimum or maximum', () => {
    expect(total('4d10min2', 1, 7, 9, 4)).toBe(22)
    expect(first('4d10min2', 1, 7, 9, 4).dice[0]).toEqual({ v: 2, was: 1 })
    expect(total('4d10max8', 1, 10, 9, 4)).toBe(21)
    expect(total('2d10min', 1, 7)).toBe(8)
  })

  it('counts successes and failures', () => {
    expect(total('3d20cs20', 20, 3, 20)).toBe(2)
    expect(total('3d20cs>10', 10, 11, 20)).toBe(2)
    expect(total('3d10cs>=6', 6, 5, 10)).toBe(2)
    expect(total('1d100cs<=20', 20)).toBe(1)
    expect(total('3d6cs', 1, 2, 3)).toBe(3)
    expect(total('3d6cf<3', 1, 2, 3)).toBe(2)
    expect(total('3d6even', 1, 2, 4)).toBe(2)
    expect(total('3d6odd', 1, 2, 4)).toBe(1)
    expect(total('2d6xodd', 1, 2, 4)).toBe(1)
    expect(total('3d12cs<=(2+4)', 6, 7, 1)).toBe(2)
  })

  it('takes failures and margins away', () => {
    expect(total('4d6cs6df1', 6, 6, 1, 3)).toBe(1)
    expect(total('5d10cs>=6df=1', 1, 1, 1, 6, 5)).toBe(-2)
    expect(total('1d10cs=10df=1', 1)).toBe(-1)
    // On its own: each failure takes one from the others' sum.
    expect(total('3d6df1', 1, 4, 5)).toBe(8)
    expect(total('3d6sf<3', 2, 4, 5)).toBe(7)
    expect(total('3d6ms10', 4, 5, 4)).toBe(3)
    expect(total('3d6ms10', 1, 2, 4)).toBe(-3)
    expect(total('3d6ms<10', 1, 2, 4)).toBe(3)
    expect(first('3d6ms10', 4, 5, 4).base).toBe(13)
  })

  it('runs modifiers left to right', () => {
    // The explosion comes after the count: its dice are summed.
    expect(total('2d6cs=6x6', 6, 5, 2)).toBe(1 + 0 + 2)
    expect(total('2d6x6cs=6', 6, 5, 2)).toBe(1)
    // Chronicles of Darkness: reroll misses once, then 10-again.
    expect(total('2d10r<8x10cs>=8', 3, 10, 9, 8)).toBe(3)
  })

  it('flips coins and rolls Fate dice', () => {
    expect(total('3dc', 2, 1, 2)).toBe(2)
    expect(total('3dcc1', 2, 1, 2)).toBe(2)
    expect(total('3dcc0', 2, 1, 2)).toBe(1)
    expect(first('4dF', 1, 2, 3, 3).dice.map((d) => d.v)).toEqual([-1, 0, 1, 1])
    expect(total('4df + 2', 1, 2, 3, 3)).toBe(3)
    expect(total('4d6df1', 1, 2, 3, 3)).toBe(7)
  })

  it('rolls pools', () => {
    expect(total('{4d6, 3d8, 2d10}kh', 4, 4, 4, 4, 5, 5, 5, 9, 9)).toBe(18)
    expect(total('{1d20,10}kh + 5', 3)).toBe(15)
    expect(total('{4d6kh3, 4d6kh3}', 1, 2, 3, 4, 6, 6, 6, 1)).toBe(27)
    expect(total('{2d6, 2d8}cs>10', 6, 5, 4, 4)).toBe(1)
    expect(total('{1d8x, 1d6x}kh', 8, 3, 5)).toBe(11)
    const pool = rollDice('{1d20,10}kh', fixed(3)).detail.parts[0] as RolledPool
    expect(pool.items.map((i) => !!i.out)).toEqual([true, false])
  })

  it('rolls how many dice, sides and targets first', () => {
    const roll = rollDice('(2d4)d8', fixed(1, 2, 8, 7, 6))
    expect(roll.total).toBe(21)
    expect(roll.detail.setup).toMatchObject([{ count: 2, sides: 4, total: 3 }])
    expect(total('1d(1d20)', 12, 5)).toBe(5)
    expect(() => total('(2d100)d6', 60)).toThrow('No máximo 50 dados')
    expect(total('(1d4-1)d6 + 2', 1)).toBe(2)
    expect(() => total('(1d4-3)d6', 1)).toThrow('Quantidade')
  })
})

describe('rolls on the wire', () => {
  /** The result as apps up to 0.46 check it: anything outside and the message is lost. */
  const oldApp = (expr: string, random = fixed(1, 2, 3, 6)) => {
    const { detail: _, expr: text, ...r } = rollDice(expr, random)
    expect(text.length).toBeLessThanOrEqual(80)
    expect(r.terms.length).toBeLessThanOrEqual(10)
    for (const n of [r.total, r.modifier]) expect(Number.isInteger(n)).toBe(true)
    for (const t of r.terms) {
      expect(t.dice >= 1 && t.dice <= 50 && t.sides >= 2 && t.sides <= 1000).toBe(true)
      expect(t.results.length <= 50 && t.kept.length === t.results.length).toBe(true)
      expect(t.results.every(Number.isInteger)).toBe(true)
    }
    return r
  }

  const EXPRS = [
    '50d6x<=6',
    '(1d4-1)d6',
    '1d(1d1000)',
    '1d6/4',
    '4dF - 3dc',
    '{4d6kh3,{2d8,1d4}kl}cs>3 + 2d6[fogo] * 2',
    Array(10).fill('50d1000rr<=6x>999').join('+').slice(0, 178),
  ]

  it('stays within what older apps read', () => {
    for (const expr of EXPRS) oldApp(expr)
    expect(oldApp('6d10cs>=8', fixed(8, 1)).terms[0]!.kept.filter(Boolean)).toHaveLength(3)
    expect(oldApp('2d6 + 3 - 1').modifier).toBe(2)
    expect(oldApp('(1d6 + 3) * 2').modifier).toBe(0)
  })

  it('arrives whole, or without the detail when it can not be read', () => {
    const event = (result: unknown) =>
      parseChatEvent(JSON.stringify({ v: 1, id: 'a', ts: 1, kind: 'roll', expr: 'x', result }))
    for (const expr of EXPRS) {
      const { expr: _, ...result } = rollDice(expr, fixed(1, 2, 3, 6))
      expect(event(result), expr).toMatchObject({ result })
    }
    const plain = { terms: [], modifier: 0, total: 4 }
    expect(event({ ...plain, detail: { parts: 'novo' } })).toMatchObject({ result: plain })
    expect(event(plain)).toMatchObject({ result: plain })
  })
})

describe('rollCommand', () => {
  it('reads the dice and the label', () => {
    expect(rollCommand('/r 1d20+5 Ataque')).toEqual({ expr: '1d20+5', label: 'Ataque' })
    expect(rollCommand('/roll 2d6 + 3')).toEqual({ expr: '2d6 + 3', label: null })
    expect(rollCommand('/R d20 Teste de Força')).toEqual({ expr: 'd20', label: 'Teste de Força' })
    expect(rollCommand('/r 1d20 5')).toEqual({ expr: '1d20', label: '5' })
    expect(rollCommand('/r 3d10kh')).toEqual({ expr: '3d10kh', label: null })
    expect(rollCommand('/r {4d6, 3d8}kh Dano')).toEqual({ expr: '{4d6, 3d8}kh', label: 'Dano' })
    expect(rollCommand('/r 1d20 - Ataque')).toEqual({ expr: '1d20', label: '- Ataque' })
    expect(rollCommand('/r 1d20 + 2 # Meu teste!')).toEqual({
      expr: '1d20 + 2',
      label: 'Meu teste!',
    })
  })

  it('tells commands without dice from other text', () => {
    expect(rollCommand('/r')).toEqual({ problem: 'Escreva os dados, como 1d20+5' })
    expect(rollCommand('/r ataque')).toHaveProperty('problem')
    expect(rollCommand('/r 3d10zz Ataque')).toEqual({
      problem: 'Não conheço o modificador “zz”',
    })
    // The second half was meant to be rolled: not a label.
    expect(rollCommand('/r 1d20 + 2d6zz')).toHaveProperty('problem')
    expect(rollCommand('/rir')).toBeNull()
    expect(rollCommand('olá /r 1d20')).toBeNull()
  })
})
