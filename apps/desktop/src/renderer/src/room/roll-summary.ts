import type { RollResult } from '@share/shared/chat'
import type {
  Comparison,
  RollDetail,
  RolledDice,
  RolledModifier,
  RolledPool,
  RollPart,
} from '@share/shared/dice'

/**
 * What a roll says at a glance: how many successes, by how much it passed, or
 * its total. Pure, shared by the chat card, the hidden rolls and the sheet.
 */

export type RollTone = 'plain' | 'success' | 'failure'
/** What shapes the card: its icon and which dice stand out. */
export type RollKind =
  'sum' | 'keep' | 'explode' | 'reroll' | 'clamp' | 'count' | 'margin' | 'pool' | 'coin' | 'fate'

export interface RollSummary {
  /** The big text: `17`, `3`, `Passou por 3`. */
  value: string
  /** What the number counts: `sucessos`. */
  unit?: string
  tone: RollTone
  /** All of it in words, for toasts and screen readers. */
  text: string
}

type Unit = 'success' | 'failure' | 'heads' | 'tails'
const UNITS: Record<Unit, [one: string, many: string]> = {
  success: ['sucesso', 'sucessos'],
  failure: ['falha', 'falhas'],
  heads: ['cara', 'caras'],
  tails: ['coroa', 'coroas'],
}
const units = (n: number, unit: Unit) => UNITS[unit][Math.abs(n) === 1 ? 0 : 1]

export const formatNumber = (n: number) => String(n).replace('-', '−').replace('.', ',')

/** The roll in detail; one from before 0.47 is put together from its terms. */
export function rollDetail(result: RollResult): RollDetail {
  if (result.detail) return result.detail
  const parts: RollPart[] = []
  result.terms.forEach((t, i) => {
    if (i || t.negative) parts.push({ t: 'op', v: t.negative ? '-' : '+' })
    parts.push({
      t: 'dice',
      count: t.dice,
      die: 'd',
      sides: t.sides,
      mods: [],
      dice: t.results.map((v, n) => (t.kept[n] ? { v } : { v, out: 'drop' })),
      total: t.results.reduce((s, v, n) => (t.kept[n] ? s + v : s), 0),
    })
  })
  if (result.modifier) {
    parts.push({ t: 'op', v: result.modifier < 0 ? '-' : '+' })
    parts.push({ t: 'num', v: Math.abs(result.modifier) })
  }
  return { expr: '', total: result.total, parts }
}

/** What a group of dice counts, or null when it is a sum. */
export function countedUnit(part: RolledDice | RolledPool): Unit | null {
  const isCoin = part.t === 'dice' && part.die === 'c'
  let unit: Unit | null = isCoin ? 'heads' : null
  for (const { m, op, to } of part.mods) {
    if (m === 'cs' || m === 'even' || m === 'odd') unit = 'success'
    else if (m === 'cf') unit = 'failure'
    else if (m === 'c' && !op && to === 0) unit = 'tails'
    else if (m === 'ms') unit = null
  }
  return unit
}

export function rollSummary(result: RollResult): RollSummary {
  const { parts, total } = rollDetail(result)
  const only = parts.length === 1 ? parts[0]! : null
  if (only?.t === 'dice') {
    const margin = only.mods.findLast((m) => m.m === 'ms')
    if (margin) return marginSummary(total, margin.op)
  }
  // Sums of counts (`4d6cs6 + 1`) still count; anything else is a number.
  const groups = parts.filter((p) => p.t === 'dice' || p.t === 'pool')
  const unit = groups.length ? countedUnit(groups[0]!) : null
  const sums = parts.every((p) => p.t !== 'op' || p.v === '+' || p.v === '-')
  if (unit && sums && groups.every((g) => countedUnit(g) === unit)) {
    const value = formatNumber(total)
    const word = units(total, unit)
    const good = unit === 'success' && total > 0
    const bad = unit === 'failure' ? total > 0 : unit === 'success' && total <= 0
    return {
      value,
      unit: word,
      tone: good ? 'success' : bad ? 'failure' : 'plain',
      text: `${value} ${word}`,
    }
  }
  const value = formatNumber(total)
  return { value, tone: 'plain', text: value }
}

function marginSummary(by: number, op: Comparison = '>='): RollSummary {
  const strict = op === '<' || op === '>'
  const passed = strict ? by > 0 : op === '=' ? by === 0 : by >= 0
  const value =
    by === 0
      ? passed
        ? 'Passou no limite'
        : 'Não passou: empatou'
      : passed
        ? `Passou por ${formatNumber(by)}`
        : op === '='
          ? `Errou por ${formatNumber(Math.abs(by))}`
          : `Faltou ${formatNumber(Math.abs(by))}`
  return { value, tone: passed ? 'success' : 'failure', text: value }
}

/** What the card is about: the last thing done to the dice that changes how they read. */
export function rollKind({ parts }: RollDetail): RollKind {
  if (parts.some((p) => p.t === 'pool')) return 'pool'
  const dice = parts.filter((p) => p.t === 'dice')
  const has = (...names: RolledModifier['m'][]) =>
    dice.some((d) => d.mods.some((m) => names.includes(m.m)))
  if (has('ms')) return 'margin'
  if (has('cs', 'cf', 'even', 'odd', 'df', 'sf')) return 'count'
  if (dice.some((d) => d.die === 'c')) return 'coin'
  if (dice.some((d) => d.die === 'f')) return 'fate'
  if (has('k', 'kh', 'kl', 'd', 'dl', 'dh')) return 'keep'
  if (has('x', 'xo')) return 'explode'
  if (has('r', 'rr')) return 'reroll'
  if (has('min', 'max')) return 'clamp'
  return 'sum'
}

export interface RollTag {
  text: string
  tone: RollTone
}

const SIGN: Record<Comparison, string> = { '=': '', '>': '> ', '>=': '≥ ', '<': '< ', '<=': '≤ ' }

/** What each modifier did, in the order they ran: `Explodiu 2×`, `Sucesso com ≥ 8`. */
export function rollTags(part: RolledDice | RolledPool): RollTag[] {
  const dice = part.t === 'dice' ? part.dice : []
  const things =
    part.t === 'pool' ? part.items.length : dice.filter((d) => d.out !== 'reroll').length
  const plain = (text: string): RollTag => ({ text, tone: 'plain' })
  const tags = part.mods.flatMap((mod): RollTag[] => {
    const { m, op = '=', to } = mod
    const n = to ?? 1
    const when = (fallback: number) => `${SIGN[op]}${formatNumber(to ?? fallback)}`
    switch (m) {
      case 'k':
      case 'kh':
        return [plain(n === 1 ? `Maior de ${things}` : `${n} maiores de ${things}`)]
      case 'kl':
        return [plain(n === 1 ? `Menor de ${things}` : `${n} menores de ${things}`)]
      case 'd':
      case 'dl':
        return [plain(n === 1 ? 'Sem o menor' : `Sem os ${n} menores`)]
      case 'dh':
        return [plain(n === 1 ? 'Sem o maior' : `Sem os ${n} maiores`)]
      case 'r':
      case 'rr': {
        const times = dice.filter((d) => d.out === 'reroll').length
        return [plain(times ? `Rerrolou ${times}×` : `Rerrola com ${when(1)}`)]
      }
      case 'x':
      case 'xo': {
        const times = dice.filter((d) => d.boom).length
        return [plain(times ? `Explodiu ${times}×` : `Explode com ${when(sidesOf(part))}`)]
      }
      case 'min':
        return to === undefined ? [] : [plain(`Mínimo ${to}`)]
      case 'max':
        return to === undefined ? [] : [plain(`Máximo ${to}`)]
      case 'cs':
        return [
          { text: to === undefined ? 'Tudo é sucesso' : `Sucesso com ${when(0)}`, tone: 'success' },
        ]
      case 'cf':
        return [
          { text: to === undefined ? 'Tudo é falha' : `Falha com ${when(0)}`, tone: 'failure' },
        ]
      case 'even':
        return [{ text: 'Sucesso nos pares', tone: 'success' }]
      case 'odd':
        return [{ text: 'Sucesso nos ímpares', tone: 'success' }]
      case 'df':
        return [{ text: `Falha com ${when(1)}: −1`, tone: 'failure' }]
      case 'sf':
        return [{ text: `Desconta quem saiu ${when(1)}`, tone: 'failure' }]
      case 'ms':
        return part.t === 'dice'
          ? [plain(`${formatNumber(part.base ?? 0)} contra ${formatNumber(to ?? 0)}`)]
          : []
      case 'c':
        return [plain(op === '=' && to === 0 ? 'Conta coroas' : 'Conta caras')]
    }
  })
  // Successes less failures: where the number comes from.
  const won = dice.filter((d) => !d.out && d.hit === 'success').length
  const lost = dice.filter((d) => !d.out && d.hit === 'failure').length
  if (won && lost && part.mods.some((m) => m.m === 'df')) {
    tags.push(plain(`${won} ${units(won, 'success')} − ${lost} ${units(lost, 'failure')}`))
  }
  return tags
}

const sidesOf = (part: RolledDice | RolledPool) => (part.t === 'dice' ? part.sides : 0)
