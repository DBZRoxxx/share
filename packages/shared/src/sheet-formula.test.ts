import { describe, expect, it } from 'vitest'
import {
  evaluateFormula,
  FormulaError,
  formulaRefs,
  parseFormula,
  renderRoll,
} from './sheet-formula'

const vars: Record<string, number> = { des: 14, des_mod: 2, prof: 3, nivel: 5, agi: 0, tr_x: 5 }
const at = (k: string) => vars[k] ?? 0
const ev = (s: string) => evaluateFormula(s, at)

describe('evaluateFormula', () => {
  it('follows precedence and parentheses', () => {
    expect(ev('1 + 2 * 3')).toBe(7)
    expect(ev('(1 + 2) * 3')).toBe(9)
    expect(ev('10 - 4 - 3')).toBe(3)
    expect(ev('-2 + 5')).toBe(3)
    expect(ev('7 / 2')).toBe(3.5)
  })

  it('reads @refs', () => {
    expect(ev('10 + @des_mod + @prof')).toBe(15)
    expect(ev('@unknown + 1')).toBe(1)
  })

  it('has the functions', () => {
    expect(ev('floor(7 / 2)')).toBe(3)
    expect(ev('ceil(7 / 2)')).toBe(4)
    expect(ev('round(2.5)')).toBe(3)
    expect(ev('abs(-4)')).toBe(4)
    expect(ev('min(@agi, 1)')).toBe(0)
    expect(ev('max(@agi, 1)')).toBe(1)
    expect(ev('max(1, 2, 3)')).toBe(3)
  })

  it('mod() is the d20 modifier', () => {
    expect(ev('mod(10)')).toBe(0)
    expect(ev('mod(@des)')).toBe(2)
    expect(ev('mod(9)')).toBe(-1)
    expect(ev('mod(1)')).toBe(-5)
    expect(ev('mod(20)')).toBe(5)
  })

  it('divides by zero as 0', () => {
    expect(ev('5 / 0')).toBe(0)
  })

  it('rejects bad input', () => {
    for (const bad of [
      '',
      '1 +',
      '(1',
      'foo(1)',
      '@',
      '1 ** 2',
      'alert(1)',
      '1; 2',
      'x'.repeat(300),
    ]) {
      expect(() => parseFormula(bad), bad).toThrow(FormulaError)
    }
  })

  it('lists refs once', () => {
    expect(formulaRefs('@a + @b * @a')).toEqual(['a', 'b'])
  })
})

describe('renderRoll', () => {
  const nums: Record<string, number> = { forca: 3, fraco: -2, zero: 0, meio: 2.7, d8: 4 }
  const fill = (t: string) => renderRoll(t, (k) => nums[k] ?? 0)

  it('takes a field without braces, as Foundry writes it', () => {
    expect(fill('1d20 + @forca')).toBe('1d20+3')
    expect(fill('1d20+@fraco')).toBe('1d20-2')
    expect(fill('1d20-@fraco')).toBe('1d20+2')
    expect(fill('(@forca)d10cs>=@forca')).toBe('(3)d10cs>=3')
    expect(fill('4d6kh@meio')).toBe('4d6kh2')
    expect(fill('1d20+@zero')).toBe('1d20')
  })

  it('leaves dice pools alone, filling what is in them', () => {
    expect(fill('{4d6, 3d8}kh')).toBe('{4d6,3d8}kh')
    expect(fill('{{@forca}d6, 1d8+@forca}kh+{@forca}')).toBe('{3d6,1d8+3}kh+3')
    expect(fill('{(@forca)d6,10}kh')).toBe('{(3)d6,10}kh')
    // A field named like a die is still a formula.
    expect(fill('1d20+{@d8}')).toBe('1d20+4')
    expect(fill('1d20+{round(@meio)}')).toBe('1d20+3')
  })

  it('keeps labels and numbers that only look like a zero to drop', () => {
    expect(fill('2d6[dano de fogo]+@forca[bônus + 0]')).toBe('2d6[dano de fogo]+3[bônus + 0]')
    expect(fill('1d20+0.5')).toBe('1d20+0.5')
    expect(fill('1d20+{@zero}*2')).toBe('1d20+0*2')
    expect(fill('3d6cs>=@zero')).toBe('3d6cs>=0')
  })

  it('fills the braces', () => {
    expect(renderRoll('1d20+{@des_mod + @prof}', at)).toBe('1d20+5')
    expect(renderRoll('{max(@agi, 1)}d20kh1+{@tr_x}', at)).toBe('1d20kh1+5')
  })

  it('tidies signs', () => {
    expect(renderRoll('1d20+{0 - 2}', at)).toBe('1d20-2')
    expect(renderRoll('1d20+{0}', at)).toBe('1d20')
    expect(renderRoll('1d20-{0 - 3}', at)).toBe('1d20+3')
  })

  it('truncates fractions', () => {
    expect(renderRoll('1d20+{7 / 2}', at)).toBe('1d20+3')
  })
})
