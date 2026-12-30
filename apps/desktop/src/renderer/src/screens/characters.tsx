import type { CharacterSummary } from '@share/shared/sheet'
import { ArrowLeft, Heart } from 'lucide-react'
import { TitleBar } from '@/components/title-bar'
import { NameAvatar } from '@/room/media-tile'
import { CharacterSheet, StatusChip } from '@/sheets/character-sheet'
import { useNav } from '@/stores/nav'

/** A character in a list: portrait, name, sheet, status and the seat bar. */
export function CharacterCard({
  character: c,
  showOwner = false,
}: {
  character: CharacterSummary
  showOwner?: boolean
}) {
  return (
    <button
      type="button"
      onClick={() => useNav.getState().openCharacter(c.id)}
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
        </div>
        <StatusChip status={c.status} />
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

/** One character, full screen, with a way back. */
export function CharacterScreen({ id }: { id: string }) {
  const back = useNav((s) => (s.view.name === 'character' ? s.view.back : null))
  const backLabel = back?.name === 'portal' ? 'Voltar à mesa' : 'Voltar'
  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <button
          type="button"
          onClick={() => useNav.getState().back()}
          className="no-drag text-muted hover:bg-surface-2 hover:text-fg flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold whitespace-nowrap"
        >
          <ArrowLeft className="size-4" /> {backLabel}
        </button>
      </TitleBar>
      <CharacterSheet id={id} onDeleted={() => useNav.getState().back()} />
    </div>
  )
}
