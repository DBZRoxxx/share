import type { CharacterSummary } from '@share/shared/sheet'
import { Heart } from 'lucide-react'
import { NameAvatar } from '@/room/media-tile'
import { openSheets } from '@/stores/table-ui'
import { StatusChip } from './character-sheet'

/** A character in a list: portrait, name, sheet, status and the seat bar. */
export function CharacterCard({
  character: c,
  showOwner = false,
  ofMestre = false,
}: {
  character: CharacterSummary
  showOwner?: boolean
  /** The Mestre's own need no approval. */
  ofMestre?: boolean
}) {
  return (
    <button
      type="button"
      onClick={() => openSheets(c.channelId, c.id)}
      className="border-border bg-surface hover:border-accent/60 hover:bg-surface-2 focus-visible:ring-accent flex flex-col gap-2 rounded-2xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <div className="flex items-center gap-3">
        <NameAvatar seed={c.id} name={c.name} size="md" src={c.portraitUrl} />
        <div className="min-w-0 flex-1">
          <p className="font-display truncate font-bold">{c.name}</p>
          <p className="text-muted truncate text-xs">
            {showOwner ? `${c.ownerName} · ` : ''}
            {c.templateName}
          </p>
          {!ofMestre && <StatusChip status={c.status} className="mt-1 inline-block" />}
        </div>
      </div>
      {c.seat && c.seat.max > 0 && <SeatBar seat={c.seat} />}
    </button>
  )
}

export function SeatBar({
  seat,
  compact = false,
}: {
  seat: NonNullable<CharacterSummary['seat']>
  compact?: boolean
}) {
  const pct = seat.max > 0 ? Math.max(0, Math.min(1, seat.value / seat.max)) : 0
  return (
    <div className="flex items-center gap-2" title={`${seat.label}: ${seat.value} / ${seat.max}`}>
      <Heart
        className={compact ? 'size-3' : 'size-3.5'}
        style={{ color: seat.color ?? '#e0675a' }}
      />
      <div className="bg-surface-3 h-1.5 flex-1 overflow-hidden rounded-full">
        <div
          className="h-full rounded-full transition-[width]"
          style={{ width: `${pct * 100}%`, background: seat.color ?? '#c2412f' }}
        />
      </div>
      <span className="text-muted text-[11px] tabular-nums">
        {seat.value}/{seat.max}
      </span>
    </div>
  )
}
