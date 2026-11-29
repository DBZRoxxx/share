import type { ChatPayload, RollResult } from '@share/shared/chat'
import { Dices, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

type Roll = Extract<ChatPayload, { kind: 'roll' }>

/** A dice roll in the mesa chat: every die (dropped ones struck out) and the total. */
export function RollCard({ roll }: { roll: Pick<Roll, 'expr' | 'label' | 'result'> }) {
  if (!roll.result) {
    return (
      <div className="border-border bg-surface-2/60 text-muted inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
        <EyeOff className="size-4" />O Mestre rolou em segredo{roll.label ? ` · ${roll.label}` : ''}
      </div>
    )
  }
  return (
    <div className="border-accent/40 bg-accent/10 inline-flex max-w-full flex-col gap-1 rounded-xl border px-3 py-2">
      <div className="flex items-center gap-2 text-xs">
        <Dices className="text-accent size-4 shrink-0" />
        {roll.label && <span className="font-semibold">{roll.label}</span>}
        <span className="text-muted font-mono">{roll.expr}</span>
      </div>
      <div className="flex items-end gap-3">
        <RollDetail result={roll.result} />
        <span className="font-display text-accent ml-auto text-2xl leading-none font-bold">
          {roll.result.total}
        </span>
      </div>
    </div>
  )
}

/** The dice of a roll: `[17] [4]` per term, then the modifier. */
export function RollDetail({ result, className }: { result: RollResult; className?: string }) {
  return (
    <span className={cn('flex flex-wrap items-center gap-1 font-mono text-xs', className)}>
      {result.terms.map((term, t) => (
        <span key={t} className="flex flex-wrap items-center gap-1">
          {(t > 0 || term.negative) && (
            <span className="text-muted">{term.negative ? '−' : '+'}</span>
          )}
          {term.results.map((value, i) => (
            <span
              key={i}
              title={`d${term.sides}`}
              className={cn(
                'rounded-md border px-1.5 py-0.5',
                term.kept[i]
                  ? value === term.sides
                    ? 'border-success/60 text-success'
                    : value === 1
                      ? 'border-danger/60 text-danger'
                      : 'border-border text-fg'
                  : 'border-border/50 text-muted line-through',
              )}
            >
              {value}
            </span>
          ))}
        </span>
      ))}
      {result.modifier !== 0 && (
        <span className="text-muted">
          {result.modifier < 0 ? '−' : '+'} {Math.abs(result.modifier)}
        </span>
      )}
    </span>
  )
}
