import type { ChatPayload, RollResult } from '@share/shared/chat'
import type { DieKind, RolledDice, RolledDie, RolledPool, RollPart } from '@share/shared/dice'
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  CircleDollarSign,
  Dices,
  Equal,
  EyeOff,
  Flame,
  Layers,
  RotateCw,
  Scale,
  Sparkles,
  Target,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Fragment } from 'react'
import { cn } from '@/lib/utils'
import {
  countedUnit,
  formatNumber,
  rollDetail,
  rollKind,
  rollSummary,
  rollTags,
  type RollKind,
  type RollTone,
} from './roll-summary'

type Roll = Extract<ChatPayload, { kind: 'roll' }>

const ICON: Record<RollKind, LucideIcon> = {
  sum: Dices,
  keep: ArrowUpDown,
  explode: Flame,
  reroll: RotateCw,
  clamp: Equal,
  count: Target,
  margin: Scale,
  pool: Layers,
  coin: CircleDollarSign,
  fate: Sparkles,
}

const TONE_TEXT: Record<RollTone, string> = {
  plain: 'text-accent',
  success: 'text-success',
  failure: 'text-danger',
}
const TONE_CARD: Record<RollTone, string> = {
  plain: 'border-accent/40 bg-accent/10',
  success: 'border-success/40 bg-success/10',
  failure: 'border-danger/40 bg-danger/10',
}

/** A dice roll in the mesa chat: what it was for, every die, and the result. */
export function RollCard({
  roll,
  by,
  own,
}: {
  roll: Pick<Roll, 'expr' | 'label' | 'result' | 'to'>
  /** Who rolled. */
  by: string
  own: boolean
}) {
  if (!roll.result) {
    // Before they said for whom (up to 0.47), only the Mestre could.
    const what =
      roll.to === 'gm'
        ? `${by} rolou para o Mestre`
        : `${roll.to ? by : 'O Mestre'} rolou em segredo`
    return (
      <div className="border-border bg-surface-2/60 text-muted inline-flex max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-sm">
        <EyeOff className="size-4 shrink-0" />
        <span className="min-w-0 break-words">
          {what}
          {roll.label ? ` · ${roll.label}` : ''}
        </span>
      </div>
    )
  }
  const detail = rollDetail(roll.result)
  const { tone } = rollSummary(roll.result)
  const Icon = ICON[rollKind(detail)]
  return (
    <div
      className={cn(
        'inline-flex max-w-full flex-col gap-1.5 rounded-xl border px-3 py-2',
        TONE_CARD[tone],
        roll.to && 'border-dashed',
      )}
    >
      {roll.to && (
        <p className="text-muted flex items-center gap-1.5 text-[11px] font-semibold">
          <EyeOff className="size-3.5 shrink-0" />
          {roll.to === 'self' ? 'Só você vê' : own ? 'Só você e o Mestre' : `Só você e ${by}`}
        </p>
      )}
      <div className="flex items-start gap-2 text-xs">
        <Icon className={cn('size-4 shrink-0', TONE_TEXT[tone])} />
        <span className="min-w-0 break-words">
          {roll.label && <span className="mr-2 font-semibold">{roll.label}</span>}
          <span className="text-muted font-mono">{detail.expr || roll.expr}</span>
        </span>
      </div>
      <RollBody result={roll.result} />
    </div>
  )
}

/** What the modifiers did, the dice, and the result standing out. */
export function RollBody({ result, className }: { result: RollResult; className?: string }) {
  const detail = rollDetail(result)
  const summary = rollSummary(result)
  const { parts, setup } = detail
  const tags = parts.flatMap((p) => (p.t === 'dice' || p.t === 'pool' ? rollTags(p) : []))
  const words = summary.value.length > 8
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {(tags.length > 0 || detail.capped) && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag, i) => (
            <span
              key={i}
              className={cn(
                'rounded-full px-2 py-px text-[10px] font-semibold tracking-wide uppercase',
                tag.tone === 'plain'
                  ? 'bg-surface-3 text-muted'
                  : tag.tone === 'success'
                    ? 'bg-success/15 text-success'
                    : 'bg-danger/15 text-danger',
              )}
            >
              {tag.text}
            </span>
          ))}
          {detail.capped && (
            <span className="bg-warning/15 text-warning rounded-full px-2 py-px text-[10px] font-semibold">
              Parou no limite de dados extras
            </span>
          )}
        </div>
      )}
      {setup && (
        <div className="text-muted flex flex-wrap items-center gap-1 text-[11px]">
          Antes:
          {setup.map((part, i) => (
            <span key={i} className="flex flex-wrap items-center gap-1">
              <Part part={part} alone />
              <span className="font-mono">= {formatNumber(part.total)}</span>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end justify-end gap-x-3 gap-y-1.5">
        <div className="mr-auto flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs">
          <Parts parts={parts} />
        </div>
        <span className={cn('flex items-baseline gap-1.5', TONE_TEXT[summary.tone])}>
          <span
            className={cn('font-display leading-none font-bold', words ? 'text-lg' : 'text-2xl')}
          >
            {summary.value}
          </span>
          {summary.unit && <span className="text-sm font-semibold">{summary.unit}</span>}
        </span>
      </div>
    </div>
  )
}

const OPERATOR: Record<string, string> = { '-': '−', '*': '×', '/': '÷' }

function Parts({ parts }: { parts: RollPart[] }) {
  return parts.map((part, i) => <Part key={i} part={part} alone={parts.length === 1} />)
}

/** `alone`: the whole roll, whose result is already the big number. */
function Part({ part, alone }: { part: RollPart; alone: boolean }) {
  if (part.t === 'op') return <span className="text-muted">{OPERATOR[part.v] ?? part.v}</span>
  if (part.t === 'num') {
    return (
      <span className="text-muted">
        {formatNumber(part.v)}
        <Flavor text={part.flavor} />
      </span>
    )
  }
  if (part.t === 'pool') return <Pool pool={part} />
  const unlike = countedUnit(part) !== null || part.base !== undefined
  return (
    <>
      <DiceGroup part={part} />
      <Flavor text={part.flavor} />
      {!alone && unlike && <span className="text-muted">({formatNumber(part.total)})</span>}
    </>
  )
}

function Flavor({ text }: { text?: string }) {
  if (!text) return null
  return (
    <span className="bg-surface-3 text-muted ml-1 rounded px-1.5 py-0.5 font-sans text-[10px]">
      {text}
    </span>
  )
}

/** A pool: each of its rolls in a box, the ones that count standing out. */
function Pool({ pool }: { pool: RolledPool }) {
  const counts = countedUnit(pool) !== null
  return (
    <span className="flex min-w-0 flex-wrap items-stretch gap-1.5">
      {pool.items.map((item, i) => {
        const lost = item.out || (counts && !item.hit)
        return (
          <span
            key={i}
            className={cn(
              'flex flex-wrap items-center gap-1 rounded-lg border px-1.5 py-1',
              item.hit === 'success'
                ? 'border-success/70 bg-success/10'
                : item.hit === 'failure'
                  ? 'border-danger/70 bg-danger/10'
                  : lost
                    ? 'border-border/60 border-dashed opacity-55'
                    : 'border-accent/70 bg-accent/10',
            )}
          >
            <Parts parts={item.parts} />
            {item.hit === 'success' && (
              <Check className="text-success size-3" aria-label="sucesso" />
            )}
            {item.hit === 'failure' && <X className="text-danger size-3" aria-label="falha" />}
            <span className={cn('font-bold', lost ? 'text-muted' : 'text-fg')}>
              = {formatNumber(item.total)}
            </span>
          </span>
        )
      })}
      <Flavor text={pool.flavor} />
    </span>
  )
}

function DiceGroup({ part }: { part: RolledDice }) {
  // With dice dropped or counted, the ones that make the result are bigger.
  const picks = part.dice.some((d) => d.out === 'drop' || d.hit)
  const counts = countedUnit(part) !== null && part.die !== 'c'
  const hidden = longRerolls(part.dice)
  return part.dice.map((die, i) => {
    if (hidden.has(i)) {
      if (hidden.has(i - 1)) return null
      let n = 1
      while (hidden.has(i + n)) n++
      return (
        <span key={i} className="text-muted text-[11px]" title={`Mais ${n} rerrolados`}>
          … +{n} …
        </span>
      )
    }
    return (
      <Fragment key={i}>
        <Die die={die} kind={part.die} sides={part.sides} picks={picks} counts={counts} />
        {(die.boom || die.out === 'reroll') && i < part.dice.length - 1 && (
          <ArrowRight className="text-muted -mx-0.5 size-3" aria-hidden />
        )}
      </Fragment>
    )
  })
}

/** The middle of long runs of rerolled dice (`rr` with bad luck), told as a count. */
function longRerolls(dice: RolledDie[]): Set<number> {
  const hidden = new Set<number>()
  for (let i = 0; i < dice.length; i++) {
    let end = i
    while (dice[end]?.out === 'reroll') end++
    if (end - i > 6) for (let n = i + 2; n < end - 1; n++) hidden.add(n)
    i = end
  }
  return hidden
}

const FACE = { c: ['Coroa', 'Cara'], f: ['−', '', '+'] } as const

const face = (v: number, kind: DieKind) =>
  kind === 'c' ? FACE.c[v]! : kind === 'f' ? FACE.f[v + 1]! : formatNumber(v)

function describe(die: RolledDie, kind: DieKind, sides: number): string {
  const name = kind === 'c' ? 'Moeda' : kind === 'f' ? 'Fate' : `d${sides}`
  const what = [
    kind === 'f' ? formatNumber(die.v) : face(die.v, kind),
    die.was !== undefined && `tinha saído ${die.was}`,
    die.extra && 'veio da explosão',
    die.boom && 'explodiu',
    die.out === 'drop' && 'descartado',
    die.out === 'reroll' && 'rerrolado',
    die.hit === 'success' && 'sucesso',
    die.hit === 'failure' && 'falha',
    die.n !== undefined && die.n < 0 && `desconta ${-die.n}`,
  ]
  return `${name}: ${what.filter(Boolean).join(', ')}`
}

function Die({
  die,
  kind,
  sides,
  picks,
  counts,
}: {
  die: RolledDie
  kind: DieKind
  sides: number
  picks: boolean
  counts: boolean
}) {
  const text = describe(die, kind, sides)
  const missed = counts && !die.hit
  const small = die.out || (picks && missed)
  const look = die.out
    ? 'border-border/50 text-muted line-through opacity-70'
    : die.hit === 'success'
      ? 'border-success/70 bg-success/15 text-success'
      : die.hit === 'failure'
        ? 'border-danger/70 bg-danger/15 text-danger'
        : missed
          ? 'border-border/60 text-muted'
          : die.boom
            ? 'border-warning/70 bg-warning/15 text-warning'
            : kind === 'c' || kind === 'f'
              ? 'border-accent/60 text-fg'
              : picks
                ? 'border-accent bg-accent/15 text-accent'
                : die.v === sides
                  ? 'border-success/60 text-success'
                  : die.v === 1
                    ? 'border-danger/60 text-danger'
                    : 'border-border text-fg'
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={cn(
        'inline-flex items-center justify-center gap-0.5 border tabular-nums',
        kind === 'c' ? 'rounded-full px-2 py-0.5 font-sans' : 'rounded-md px-1.5 py-0.5',
        kind === 'f' && 'size-6 px-0 text-sm font-bold',
        picks && !small && kind === 'd' && 'px-2 py-1 text-sm font-bold',
        look,
      )}
    >
      {die.was !== undefined && (
        <>
          <span className="text-muted text-[10px] line-through">{die.was}</span>
          <ArrowRight className="text-muted size-2.5" />
        </>
      )}
      {face(die.v, kind)}
      {die.boom && <Flame className="size-3" />}
      {!die.out && die.hit === 'success' && <Check className="size-3" />}
      {!die.out && die.hit === 'failure' && <X className="size-3" />}
      {!die.out && die.n !== undefined && die.n < 0 && (
        <span className="text-[10px]">{formatNumber(die.n)}</span>
      )}
    </span>
  )
}
