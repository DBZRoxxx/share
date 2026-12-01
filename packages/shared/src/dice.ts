/**
 * Dice expressions for the mesa: `1d20+5`, `2d6+1d4-1`, `2d20kh1` (keep the
 * highest: advantage), `2d20kl1` (disadvantage), `4d20kh1`, `1d100`, `d8`.
 * Rolled by the server so nobody can fake a result.
 */

export const DICE_MAX_PER_TERM = 50
export const DICE_MAX_SIDES = 1000
export const DICE_MAX_TERMS = 10
export const DICE_EXPR_MAX = 80

export interface DiceTerm {
  /** Number of dice rolled. */
  dice: number
  sides: number
  /** Keep only the highest (kh) or lowest (kl) n dice. */
  keep?: { mode: 'kh' | 'kl'; count: number }
  /** Negative term: `-1d4`. */
  negative: boolean
}

export interface ParsedDice {
  terms: DiceTerm[]
  modifier: number
}

export interface RolledTerm {
  dice: number
  sides: number
  results: number[]
  /** Which results count toward the total (false: dropped by kh/kl). */
  kept: boolean[]
  negative: boolean
}

export interface DiceRoll {
  /** The expression, normalized (`1d20 + 5`). */
  expr: string
  terms: RolledTerm[]
  modifier: number
  total: number
}

const TOKEN = /([+-])?\s*(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?|(\d+))/giy

/** Parses an expression; null when it is not valid dice. */
export function parseDice(input: string): ParsedDice | null {
  const source = input.trim().toLowerCase()
  if (!source || source.length > DICE_EXPR_MAX) return null
  const terms: DiceTerm[] = []
  let modifier = 0
  let index = 0
  let first = true
  while (index < source.length) {
    while (source[index] === ' ') index++
    if (index >= source.length) break
    TOKEN.lastIndex = index
    const m = TOKEN.exec(source)
    if (!m || m.index !== index) return null
    const sign = m[1]
    if (!first && !sign) return null
    const negative = sign === '-'
    if (m[3] !== undefined) {
      const dice = m[2] ? Number(m[2]) : 1
      const sides = Number(m[3])
      if (dice < 1 || dice > DICE_MAX_PER_TERM || sides < 2 || sides > DICE_MAX_SIDES) return null
      let keep: DiceTerm['keep']
      if (m[4]) {
        const count = Number(m[5])
        if (count < 1 || count > dice) return null
        keep = { mode: m[4] as 'kh' | 'kl', count }
      }
      terms.push({ dice, sides, keep, negative })
    } else {
      const value = Number(m[6])
      if (!Number.isSafeInteger(value) || value > 10_000) return null
      modifier += negative ? -value : value
    }
    index = TOKEN.lastIndex
    first = false
  }
  if (!terms.length || terms.length > DICE_MAX_TERMS) return null
  return { terms, modifier }
}

/** Text form of a parsed expression: `2d20kh1 + 1d4 - 1`. */
export function formatDice({ terms, modifier }: ParsedDice): string {
  const parts = terms.map((t, i) => {
    const body = `${t.dice}d${t.sides}${t.keep ? `${t.keep.mode}${t.keep.count}` : ''}`
    return i === 0 ? (t.negative ? `-${body}` : body) : `${t.negative ? '-' : '+'} ${body}`
  })
  if (modifier) parts.push(`${modifier < 0 ? '-' : '+'} ${Math.abs(modifier)}`)
  return parts.join(' ')
}

/**
 * Rolls an expression. `random(sides)` returns an integer in [1, sides]
 * (the server passes a crypto source; tests pass a fixed sequence).
 */
export function rollDice(input: string, random: (sides: number) => number): DiceRoll | null {
  const parsed = parseDice(input)
  if (!parsed) return null
  let total = parsed.modifier
  const terms = parsed.terms.map((t): RolledTerm => {
    const results = Array.from({ length: t.dice }, () => random(t.sides))
    let kept = results.map(() => true)
    if (t.keep) {
      const order = results
        .map((value, i) => ({ value, i }))
        .sort((a, b) => (t.keep!.mode === 'kh' ? b.value - a.value : a.value - b.value))
      const keep = new Set(order.slice(0, t.keep.count).map((o) => o.i))
      kept = results.map((_, i) => keep.has(i))
    }
    const sum = results.reduce((s, v, i) => (kept[i] ? s + v : s), 0)
    total += t.negative ? -sum : sum
    return { dice: t.dice, sides: t.sides, results, kept, negative: t.negative }
  })
  return { expr: formatDice(parsed), terms, modifier: parsed.modifier, total }
}

/**
 * A chat roll command: `/r 1d20+5 Ataque` (or `/roll`). The longest start
 * that is valid dice is the expression; the rest is the label. Null when the
 * text is not a roll command; `invalid` when it is one without valid dice.
 */
export function rollCommand(
  text: string,
): { expr: string; label: string | null } | 'invalid' | null {
  const m = /^\/r(?:oll)?(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return null
  const words = (m[1] ?? '').trim().split(/\s+/).filter(Boolean)
  for (let n = words.length; n > 0; n--) {
    const expr = words.slice(0, n).join(' ')
    if (parseDice(expr)) {
      const label = words.slice(n).join(' ').slice(0, 80)
      return { expr, label: label || null }
    }
  }
  return 'invalid'
}
