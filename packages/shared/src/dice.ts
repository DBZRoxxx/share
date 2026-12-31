/**
 * Dice expressions for the mesa, written like Foundry's: `1d20+5`, `3d10kh`,
 * `6d10x10cs>=8`, `{4d6kh3, 2d8}kh`, `floor((2d4)d8 / 2)`, `4dF`, `3dc`.
 * Modifiers run left to right, each one once, over what the ones before left.
 * Rolled by the server so nobody can fake a result.
 */

export const DICE_MAX_PER_TERM = 50
export const DICE_MAX_SIDES = 1000
export const DICE_MAX_TERMS = 10
export const DICE_EXPR_MAX = 200
/** Dice added by rerolls and explosions in one roll: an endless `rr` or `x` stops here. */
export const DICE_MAX_EXTRA = 100
/** What the chat of 0.46 and before accepts as a roll's expression. */
const LEGACY_EXPR_MAX = 80
const NUMBER_MAX = 1_000_000
const FLAVOR_MAX = 40
const DEPTH_MAX = 8

export type Comparison = '=' | '>' | '>=' | '<' | '<='
/** d: numbered; c: coin (1 heads, 0 tails); f: Fate (-1, 0, 1). */
export type DieKind = 'd' | 'c' | 'f'

const MODIFIERS = [
  ...['k', 'kh', 'kl', 'd', 'dl', 'dh'],
  ...['r', 'rr', 'x', 'xo', 'min', 'max'],
  ...['cs', 'cf', 'even', 'odd', 'df', 'sf', 'ms', 'c'],
] as const
export type ModifierName =
  | 'k'
  | 'kh'
  | 'kl'
  | 'd'
  | 'dl'
  | 'dh'
  | 'r'
  | 'rr'
  | 'x'
  | 'xo'
  | 'min'
  | 'max'
  | 'cs'
  | 'cf'
  | 'even'
  | 'odd'
  | 'df'
  | 'sf'
  | 'ms'
  | 'c'

const KEEP_DROP = ['k', 'kh', 'kl', 'd', 'dl', 'dh']
/** Modifiers each thing takes (numbered dice take every one but the coin's call). */
const ALLOWED: Record<DieKind | 'pool', readonly string[]> = {
  d: MODIFIERS.filter((m) => m !== 'c'),
  c: ['c'],
  f: [...KEEP_DROP, 'r', 'rr'],
  pool: [...KEEP_DROP, 'cs', 'cf'],
}

const FUNCTIONS: Record<string, (...xs: number[]) => number> = {
  floor: (x = 0) => Math.floor(x),
  ceil: (x = 0) => Math.ceil(x),
  round: (x = 0) => Math.round(x),
  abs: (x = 0) => Math.abs(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
}

/** Why an expression can't be rolled, in Portuguese. */
export class DiceError extends Error {}

/* --------------------------------- Parsed -------------------------------- */

interface Modifier {
  name: ModifierName
  /** `x5=10`: at most this many times. */
  limit?: Expr
  op?: Comparison
  /** The number compared with (or how many to keep, or the minimum…). */
  target?: Expr
}

type Operator = '+' | '-' | '*' | '/'

type Expr =
  | { t: 'num'; v: number; flavor?: string }
  | { t: 'neg'; e: Expr }
  | { t: 'bin'; op: Operator; a: Expr; b: Expr }
  | { t: 'group'; e: Expr }
  | { t: 'call'; fn: string; args: Expr[] }
  | { t: 'dice'; count: Expr; die: DieKind; sides: Expr; mods: Modifier[]; flavor?: string }
  | { t: 'pool'; items: Expr[]; mods: Modifier[]; flavor?: string }

export type ParsedDice = Expr

/* --------------------------------- Rolled -------------------------------- */

/** A modifier as it was applied, with its numbers worked out. */
export interface RolledModifier {
  m: ModifierName
  limit?: number
  op?: Comparison
  to?: number
}

/** One die on the table. A rerolled or exploding die is followed by the die it brought. */
export interface RolledDie {
  v: number
  /** What it showed before `min` or `max` replaced it. */
  was?: number
  /** Out of the result: dropped, or rerolled. */
  out?: 'drop' | 'reroll'
  /** It exploded: the next die came from it. */
  boom?: boolean
  /** Added by an explosion. */
  extra?: boolean
  hit?: 'success' | 'failure'
  /** What it adds to the total, when that is not its value. */
  n?: number
}

export interface RolledDice {
  t: 'dice'
  count: number
  die: DieKind
  sides: number
  mods: RolledModifier[]
  dice: RolledDie[]
  total: number
  /** The dice's sum before `ms` compared it. */
  base?: number
  flavor?: string
}

export interface RolledPoolItem {
  parts: RollPart[]
  total: number
  out?: boolean
  hit?: 'success' | 'failure'
}

export interface RolledPool {
  t: 'pool'
  items: RolledPoolItem[]
  mods: RolledModifier[]
  total: number
  flavor?: string
}

/** A roll as it reads, left to right. */
export type RollPart =
  { t: 'op'; v: string } | { t: 'num'; v: number; flavor?: string } | RolledDice | RolledPool

export interface RollDetail {
  /** The whole expression, tidied. */
  expr: string
  /** The exact total (up to two decimals). */
  total: number
  parts: RollPart[]
  /** Dice rolled first to know how many dice, sides or which target: `(2d4)d8`. */
  setup?: RolledDice[]
  /** Rerolls or explosions stopped at the limit. */
  capped?: boolean
}

export interface RolledTerm {
  dice: number
  sides: number
  results: number[]
  /** Which results count toward the total. */
  kept: boolean[]
  negative: boolean
}

/**
 * `terms`, `modifier` and `total` are what apps up to 0.46 read (within the
 * limits they accept); `detail` is everything that happened.
 */
export interface DiceRoll {
  /** The expression, tidied (`1d20 + 5`) and cut to what older apps accept. */
  expr: string
  terms: RolledTerm[]
  modifier: number
  total: number
  detail: RollDetail
}

/* --------------------------------- Parsing ------------------------------- */

const NUM = (v: number): Expr => ({ t: 'num', v })

class Parser {
  private i = 0
  private depth = 0
  terms = 0

  constructor(private readonly s: string) {}

  parse(): Expr {
    const root = this.expr()
    this.space()
    if (this.i < this.s.length) this.unexpected()
    return root
  }

  private space() {
    while (/\s/.test(this.s[this.i] ?? '')) this.i++
  }

  private take(re: RegExp): string | null {
    re.lastIndex = this.i
    const m = re.exec(this.s)
    if (!m) return null
    this.i += m[0].length
    return m[0]
  }

  private eat(ch: string): boolean {
    this.space()
    if (this.s[this.i] !== ch) return false
    this.i++
    return true
  }

  private unexpected(): never {
    const rest = this.s.slice(this.i).trim()
    throw new DiceError(
      rest ? `Não entendi “${/^\S{1,20}/.exec(rest)![0]}”` : 'A expressão está incompleta',
    )
  }

  private close(ch: string) {
    if (this.eat(ch)) return
    this.space()
    if (this.i < this.s.length) this.unexpected()
    throw new DiceError(`Falta fechar “${ch}”`)
  }

  private expr(): Expr {
    if (++this.depth > DEPTH_MAX) throw new DiceError('Parênteses demais, um dentro do outro')
    let a = this.product()
    for (;;) {
      const op = this.eat('+') ? '+' : this.eat('-') ? '-' : null
      if (!op) break
      a = { t: 'bin', op, a, b: this.product() }
    }
    this.depth--
    return a
  }

  private product(): Expr {
    let a = this.signed()
    for (;;) {
      const op = this.eat('*') ? '*' : this.eat('/') ? '/' : null
      if (!op) return a
      a = { t: 'bin', op, a, b: this.signed() }
    }
  }

  private signed(): Expr {
    return this.eat('-') ? { t: 'neg', e: this.primary() } : this.primary()
  }

  private primary(): Expr {
    this.space()
    const fn = this.take(/(?:floor|ceil|round|abs|min|max)(?=\s*\()/iy)?.toLowerCase()
    if (fn) {
      this.eat('(')
      const args = this.list(')')
      if (args.length > 1 && fn !== 'min' && fn !== 'max') {
        throw new DiceError(`${fn}(…) recebe só um valor`)
      }
      return { t: 'call', fn, args }
    }
    if (this.eat('{')) {
      const items = this.list('}')
      return { t: 'pool', items, mods: this.modifiers('pool'), ...this.flavor() }
    }
    let count: Expr | null = null
    if (this.eat('(')) {
      count = { t: 'group', e: this.expr() }
      this.close(')')
    } else {
      const n = this.take(/\d+(?:\.\d+)?/y)
      if (n !== null) {
        if (Number(n) > NUMBER_MAX) throw new DiceError('Número grande demais')
        count = NUM(Number(n))
      }
    }
    if (this.take(/d(?=[\d(cf])/iy)) return this.dice(count)
    if (!count) this.unexpected()
    return count.t === 'num' ? { ...count, ...this.flavor() } : count
  }

  private list(end: string): Expr[] {
    const out = [this.expr()]
    while (this.eat(',')) out.push(this.expr())
    this.close(end)
    if (out.length > DICE_MAX_TERMS) throw new DiceError(`No máximo ${DICE_MAX_TERMS} itens`)
    return out
  }

  private dice(count: Expr | null): Expr {
    if (++this.terms > DICE_MAX_TERMS) {
      throw new DiceError(`No máximo ${DICE_MAX_TERMS} grupos de dados por rolagem`)
    }
    if (count?.t === 'num') checkCount(count.v, 1)
    const special = this.take(/[cf]/iy)?.toLowerCase() as DieKind | undefined
    const die = special ?? 'd'
    let sides = NUM(die === 'c' ? 2 : 3)
    if (!special) {
      sides = this.amount()!
      if (sides.t === 'num') checkSides(sides.v, 2)
    }
    return {
      t: 'dice',
      count: count ?? NUM(1),
      die,
      sides,
      mods: this.modifiers(die),
      ...this.flavor(),
    }
  }

  /** A whole number, or an expression in parentheses; null when neither comes next. */
  private amount(signed = false): Expr | null {
    const n = this.take(signed ? /-?\d+/y : /\d+/y)
    if (n !== null) return NUM(Number(n))
    if (this.s[this.i] !== '(') return null
    this.i++
    const e = this.expr()
    this.close(')')
    return { t: 'group', e }
  }

  private flavor(): { flavor?: string } {
    const m = this.take(/\[[^[\]]*\]/y)
    const flavor = m?.slice(1, -1).trim().slice(0, FLAVOR_MAX)
    return flavor ? { flavor } : {}
  }

  private modifiers(of: DieKind | 'pool'): Modifier[] {
    const out: Modifier[] = []
    while (/[a-z]/i.test(this.s[this.i] ?? '')) {
      const start = this.i
      const word = this.take(/[a-z]+/iy)!.toLowerCase()
      this.i = start
      // The longest name wins, except that `xodd` is `x` and `odd`.
      const name = MODIFIERS.filter(
        (m) => word.startsWith(m) && !(m === 'xo' && word.startsWith('xodd')),
      ).sort((a, b) => b.length - a.length)[0] as ModifierName | undefined
      if (!name) throw new DiceError(`Não conheço o modificador “${word.slice(0, 20)}”`)
      if (!ALLOWED[of].includes(name)) {
        const what = { d: 'dados comuns', c: 'moedas', f: 'dados Fate', pool: 'conjuntos' }[of]
        throw new DiceError(`O modificador “${name}” não vale para ${what}`)
      }
      this.i += name.length
      out.push(this.modifier(name))
      if (out.length > 10) throw new DiceError('Modificadores demais')
    }
    return out
  }

  private modifier(name: ModifierName): Modifier {
    if (name === 'even' || name === 'odd') return { name }
    if (KEEP_DROP.includes(name) || name === 'min' || name === 'max') {
      const target = this.amount()
      return target ? { name, target } : { name }
    }
    const first = this.amount()
    const op = this.take(/<=|>=|<|>|=/y) as Comparison | null
    if (!op) {
      if (!first && name === 'ms') throw new DiceError('“ms” precisa de um alvo, como 3d6ms10')
      return first ? { name, target: first } : { name }
    }
    const target = this.amount(true)
    if (!target) throw new DiceError(`Falta um número depois de “${name}${op}”`)
    if (!first) return { name, op, target }
    if (name !== 'x' && name !== 'r' && name !== 'rr') {
      throw new DiceError(`“${name}” não recebe um número antes de “${op}”`)
    }
    return { name, limit: first, op, target }
  }
}

function checkCount(n: number, min: number) {
  if (!Number.isInteger(n) || n < min) throw new DiceError('Quantidade de dados inválida')
  if (n > DICE_MAX_PER_TERM) {
    throw new DiceError(`No máximo ${DICE_MAX_PER_TERM} dados de cada vez`)
  }
}

function checkSides(n: number, min: number) {
  if (!Number.isInteger(n) || n < min || n > DICE_MAX_SIDES) {
    throw new DiceError(`Um dado tem de 2 a ${DICE_MAX_SIDES} lados`)
  }
}

function parse(input: string): ParsedDice {
  const source = input.trim()
  if (!source) throw new DiceError('Escreva os dados, como 1d20+5')
  if (source.length > DICE_EXPR_MAX) {
    throw new DiceError(`A expressão passa de ${DICE_EXPR_MAX} caracteres`)
  }
  const parser = new Parser(source)
  const root = parser.parse()
  if (!parser.terms) throw new DiceError('Falta um dado, como 1d20')
  return root
}

/** Parses an expression; null when it is not valid dice. */
export function parseDice(input: string): ParsedDice | null {
  try {
    return parse(input)
  } catch (error) {
    if (error instanceof DiceError) return null
    throw error
  }
}

/** What is wrong with an expression, or null when it can be rolled. */
export function diceProblem(input: string): string | null {
  try {
    parse(input)
    return null
  } catch (error) {
    if (error instanceof DiceError) return error.message
    throw error
  }
}

/** Text form of a parsed expression: `2d20kh + 1d4 - 1`. */
export function formatDice(e: ParsedDice): string {
  switch (e.t) {
    case 'num':
      return `${e.v}${e.flavor ? `[${e.flavor}]` : ''}`
    case 'neg':
      return `-${formatDice(e.e)}`
    case 'bin':
      return `${formatDice(e.a)} ${e.op} ${formatDice(e.b)}`
    case 'group':
      return `(${formatDice(e.e)})`
    case 'call':
      return `${e.fn}(${e.args.map(formatDice).join(', ')})`
    case 'pool':
      return `{${e.items.map(formatDice).join(', ')}}${formatTail(e)}`
    case 'dice': {
      const sides = e.die === 'd' ? formatDice(e.sides) : e.die === 'f' ? 'F' : 'c'
      return `${formatDice(e.count)}d${sides}${formatTail(e)}`
    }
  }
}

function formatTail({ mods, flavor }: { mods: Modifier[]; flavor?: string }): string {
  const amount = (e?: Expr) => (e ? formatDice(e) : '')
  return (
    mods.map((m) => `${m.name}${amount(m.limit)}${m.op ?? ''}${amount(m.target)}`).join('') +
    (flavor ? `[${flavor}]` : '')
  )
}

/* --------------------------------- Rolling ------------------------------- */

export function compare(v: number, op: Comparison, target: number): boolean {
  if (op === '=') return v === target
  if (op === '>') return v > target
  if (op === '>=') return v >= target
  if (op === '<') return v < target
  return v <= target
}

const rounded = (n: number) => {
  if (!Number.isFinite(n)) throw new DiceError('A conta divide por zero')
  // `+ 0` turns -0 into 0.
  return Math.round(n * 100) / 100 + 0
}

/** The indexes kept of `values` by a keep or drop modifier. */
function keptOf(values: number[], { m, to = 1 }: RolledModifier): Set<number> {
  const high = values.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i)
  const low = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v || a.i - b.i)
  const picked =
    m === 'k' || m === 'kh'
      ? high.slice(0, to)
      : m === 'kl'
        ? low.slice(0, to)
        : m === 'dh'
          ? high.slice(to)
          : low.slice(to)
  return new Set(picked.map((p) => p.i))
}

class Roller {
  private extra = 0
  capped = false
  setup: RolledDice[] = []

  constructor(private readonly random: (sides: number) => number) {}

  eval(e: Expr): { v: number; parts: RollPart[] } {
    switch (e.t) {
      case 'num':
        return { v: e.v, parts: [{ ...e }] }
      case 'neg': {
        const { v, parts } = this.eval(e.e)
        return { v: -v, parts: [{ t: 'op', v: '-' }, ...parts] }
      }
      case 'bin': {
        const a = this.eval(e.a)
        const b = this.eval(e.b)
        const v =
          e.op === '+' ? a.v + b.v : e.op === '-' ? a.v - b.v : e.op === '*' ? a.v * b.v : a.v / b.v
        return { v, parts: [...a.parts, { t: 'op', v: e.op }, ...b.parts] }
      }
      case 'group': {
        const { v, parts } = this.eval(e.e)
        return { v, parts: [{ t: 'op', v: '(' }, ...parts, { t: 'op', v: ')' }] }
      }
      case 'call': {
        const args = e.args.map((a) => this.eval(a))
        const parts = args.flatMap((a, i): RollPart[] =>
          i ? [{ t: 'op', v: ',' }, ...a.parts] : a.parts,
        )
        return {
          v: FUNCTIONS[e.fn]!(...args.map((a) => a.v)),
          parts: [{ t: 'op', v: `${e.fn}(` }, ...parts, { t: 'op', v: ')' }],
        }
      }
      case 'dice': {
        const part = this.dice(e)
        return { v: part.total, parts: [part] }
      }
      case 'pool': {
        const part = this.pool(e)
        return { v: part.total, parts: [part] }
      }
    }
  }

  /** A number the roll needs first; dice in it are shown apart. */
  private amount(e: Expr): number {
    const { v, parts } = this.eval(e)
    const dice = (ps: RollPart[]): RolledDice[] =>
      ps.flatMap((p) =>
        p.t === 'dice' ? [p] : p.t === 'pool' ? p.items.flatMap((i) => dice(i.parts)) : [],
      )
    this.setup.push(...dice(parts))
    return Math.floor(rounded(v))
  }

  private mods(mods: Modifier[]): RolledModifier[] {
    return mods.map((m) => ({
      m: m.name,
      ...(m.limit ? { limit: this.amount(m.limit) } : {}),
      ...(m.op ? { op: m.op } : {}),
      ...(m.target ? { to: this.amount(m.target) } : {}),
    }))
  }

  private dice(e: Extract<Expr, { t: 'dice' }>): RolledDice {
    const count = this.amount(e.count)
    checkCount(count, 0)
    const sides = this.amount(e.sides)
    checkSides(sides, 1)
    const mods = this.mods(e.mods)
    const one = () =>
      e.die === 'c' ? this.random(2) - 1 : e.die === 'f' ? this.random(3) - 2 : this.random(sides)
    let dice: RolledDie[] = Array.from({ length: count }, () => ({ v: one() }))
    let margin: RolledModifier | null = null
    for (const mod of mods) {
      if (mod.m === 'ms') margin = mod
      else dice = this.apply(mod, dice, sides, one)
    }
    const sum = dice.reduce((s, d) => (d.out ? s : s + (d.n ?? d.v)), 0)
    const part: RolledDice = { t: 'dice', count, die: e.die, sides, mods, dice, total: sum }
    if (margin) {
      const to = margin.to ?? 0
      part.base = sum
      part.total = margin.op === '<' || margin.op === '<=' ? to - sum : sum - to
    }
    if (e.flavor) part.flavor = e.flavor
    return part
  }

  /** One modifier over the dice so far. */
  private apply(
    mod: RolledModifier,
    dice: RolledDie[],
    sides: number,
    one: () => number,
  ): RolledDie[] {
    const { m, to } = mod
    const op = mod.op ?? '='
    const live = dice.filter((d) => !d.out)
    switch (m) {
      case 'k':
      case 'kh':
      case 'kl':
      case 'd':
      case 'dl':
      case 'dh': {
        const values = live.map((d) => d.v)
        const kept = keptOf(values, mod)
        live.forEach((d, i) => {
          if (!kept.has(i)) d.out = 'drop'
        })
        return dice
      }
      case 'r':
      case 'rr':
      case 'x':
      case 'xo': {
        const reroll = m === 'r' || m === 'rr'
        const target = to ?? (reroll ? 1 : sides)
        // How far a chain goes from each die: `r` and `xo` once, `x5=10` five times.
        const chain = m === 'r' || m === 'xo' ? 1 : (mod.limit ?? Infinity)
        // `r3=1` rerolls at most three dice.
        let left = m === 'r' ? (mod.limit ?? Infinity) : Infinity
        const out: RolledDie[] = []
        for (const first of dice) {
          out.push(first)
          let die = first
          for (let n = 0; n < chain && left > 0; n++) {
            if (die.out || !compare(die.v, op, target)) break
            if (this.extra >= DICE_MAX_EXTRA) {
              this.capped = true
              break
            }
            this.extra++
            left--
            const next: RolledDie = { v: one() }
            if (reroll) {
              die.out = 'reroll'
              // It takes the place of the other in the explosion, too.
              if (die.extra) next.extra = true
            } else {
              die.boom = true
              next.extra = true
            }
            out.push(next)
            die = next
          }
        }
        return out
      }
      case 'min':
      case 'max':
        if (to === undefined) return dice
        for (const d of live) {
          if (m === 'min' ? d.v >= to : d.v <= to) continue
          d.was ??= d.v
          d.v = to
        }
        return dice
      case 'cs':
      case 'cf':
      case 'c':
      case 'even':
      case 'odd':
        for (const d of live) {
          const yes =
            m === 'even'
              ? d.v % 2 === 0
              : m === 'odd'
                ? d.v % 2 !== 0
                : m === 'c'
                  ? compare(d.v, op, to ?? 1)
                  : to === undefined || compare(d.v, op, to)
          d.n = yes ? 1 : 0
          if (yes) d.hit = m === 'cf' ? 'failure' : 'success'
          else delete d.hit
        }
        return dice
      case 'df':
      case 'sf':
        for (const d of live) {
          if (d.hit === 'success' || !compare(d.v, op, to ?? 1)) continue
          d.hit = 'failure'
          d.n = m === 'df' ? -1 : -d.v
        }
        return dice
      case 'ms':
        return dice
    }
  }

  private pool(e: Extract<Expr, { t: 'pool' }>): RolledPool {
    const items = e.items.map((item): RolledPoolItem => {
      const { v, parts } = this.eval(item)
      return { parts, total: rounded(v) }
    })
    const mods = this.mods(e.mods)
    let counted = false
    for (const mod of mods) {
      const live = items.filter((i) => !i.out)
      if (mod.m === 'cs' || mod.m === 'cf') {
        counted = true
        for (const i of live) {
          if (mod.to === undefined || compare(i.total, mod.op ?? '=', mod.to)) {
            i.hit = mod.m === 'cs' ? 'success' : 'failure'
          } else delete i.hit
        }
        continue
      }
      const values = live.map((i) => i.total)
      const kept = keptOf(values, mod)
      live.forEach((i, n) => {
        if (!kept.has(n)) i.out = true
      })
    }
    const live = items.filter((i) => !i.out)
    const total = counted ? live.filter((i) => i.hit).length : live.reduce((s, i) => s + i.total, 0)
    return { t: 'pool', items, mods, total, ...(e.flavor ? { flavor: e.flavor } : {}) }
  }
}

/** Every group of dice of a roll, in order; `out` for those in a pool's dropped items. */
export function diceOf(parts: RollPart[], out = false): { part: RolledDice; out: boolean }[] {
  return parts.flatMap((p) =>
    p.t === 'dice'
      ? [{ part: p, out }]
      : p.t === 'pool'
        ? p.items.flatMap((i) => diceOf(i.parts, out || !!i.out))
        : [],
  )
}

/** The sum of the plain numbers of `1d20 + 2 - 1`; 0 when it is more than sums. */
function plainModifier(e: Expr): number {
  const sum = (x: Expr): number | null => {
    if (x.t === 'num') return x.v
    if (x.t === 'dice' || x.t === 'pool') return 0
    if (x.t === 'neg') {
      const v = sum(x.e)
      return v === null ? null : -v
    }
    if (x.t !== 'bin' || x.op === '*' || x.op === '/') return null
    const a = sum(x.a)
    const b = sum(x.b)
    return a === null || b === null ? null : x.op === '+' ? a + b : a - b
  }
  return Math.round(sum(e) ?? 0) + 0
}

/** The terms as apps up to 0.46 read them, within the limits they accept. */
function legacyTerms(parts: RollPart[]): RolledTerm[] {
  const negative = new Set(
    parts.filter((_, i) => {
      const before = parts[i - 1]
      return before?.t === 'op' && before.v === '-'
    }),
  )
  return diceOf(parts)
    .slice(0, 10)
    .map(({ part, out }) => {
      const dice = part.dice.slice(0, 50)
      return {
        dice: Math.min(50, Math.max(1, part.dice.length)),
        sides: Math.max(2, part.sides),
        results: dice.map((d) => d.v),
        kept: dice.map((d) => !out && !d.out && d.n !== 0),
        negative: negative.has(part),
      }
    })
}

/**
 * Rolls an expression. `random(sides)` returns an integer in [1, sides]
 * (the server passes a crypto source; tests pass a fixed sequence).
 * Throws a DiceError for what can't be rolled.
 */
export function rollDice(input: string, random: (sides: number) => number): DiceRoll {
  const root = parse(input)
  const roller = new Roller(random)
  const { v, parts } = roller.eval(root)
  const total = rounded(v)
  const expr = formatDice(root)
  return {
    expr: expr.slice(0, LEGACY_EXPR_MAX),
    terms: legacyTerms(parts),
    modifier: plainModifier(root),
    total: Math.round(total) + 0,
    detail: {
      expr,
      total,
      parts,
      ...(roller.setup.length ? { setup: roller.setup } : {}),
      ...(roller.capped ? { capped: true } : {}),
    },
  }
}

/**
 * A chat roll command: `/r 1d20+5 Ataque` (or `/roll`). The longest start
 * that is valid dice is the expression; the rest is the label, which can also
 * come after a `#`. Null when the text is not a roll command; `problem` when
 * it is one that can't be rolled.
 */
export function rollCommand(
  text: string,
): { expr: string; label: string | null } | { problem: string } | null {
  const m = /^\/r(?:oll)?(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return null
  const { expr: source, label: flavor } = splitLabel(m[1] ?? '')
  if (flavor) {
    const problem = diceProblem(source)
    return problem ? { problem } : { expr: source, label: flavor }
  }
  const words = source.split(/\s+/).filter(Boolean)
  for (let n = words.length; n > 0; n--) {
    const expr = words.slice(0, n).join(' ')
    if (!parseDice(expr)) continue
    const label = words.slice(n).join(' ').slice(0, 80)
    // `1d20 + 5zz`: the rest was meant to be rolled, not a label.
    if (/^[-+*/]\s*[\d({]/.test(label)) break
    return { expr, label: label || null }
  }
  return { problem: diceProblem(words.join(' ')) ?? 'Expressão de dados inválida' }
}

/** `1d20 + 2 # Ataque`: the dice and what they are for. */
export function splitLabel(text: string): { expr: string; label: string | null } {
  const at = text.indexOf('#')
  if (at === -1) return { expr: text.trim(), label: null }
  return {
    expr: text.slice(0, at).trim(),
    label:
      text
        .slice(at + 1)
        .trim()
        .slice(0, 80) || null,
  }
}
