import type { CharacterSummary } from '@share/shared/sheet'
import { ArrowLeft, Heart, Loader2, ScrollText } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { HomeTabs } from '@/components/home-tabs'
import { TitleBar } from '@/components/title-bar'
import { NameAvatar } from '@/room/media-tile'
import { CharacterSheet, StatusChip } from '@/sheets/character-sheet'
import { useNav } from '@/stores/nav'
import { useSheets } from '@/stores/sheets'

/** Personagens: every character of the user, grouped by Portal. */
export function CharactersScreen() {
  const mine = useSheets((s) => s.mine)
  useEffect(() => {
    void useSheets.getState().loadMine()
  }, [])
  const groups = useMemo(() => {
    const byPortal = new Map<string, { name: string; list: CharacterSummary[] }>()
    for (const c of mine ?? []) {
      const key = c.portal?.id ?? ''
      const group = byPortal.get(key) ?? { name: c.portal?.name ?? 'Portal', list: [] }
      group.list.push(c)
      byPortal.set(key, group)
    }
    return [...byPortal.values()]
  }, [mine])

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <HomeTabs current="characters" />
      </TitleBar>
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-8 py-10">
          <header>
            <h1 className="font-display text-3xl font-bold">Seus personagens</h1>
            <p className="text-muted mt-1 text-sm">
              {mine?.length
                ? `${mine.length} ${mine.length === 1 ? 'personagem' : 'personagens'} em suas mesas`
                : 'Cada mesa tem as fichas que o Mestre publicou. Crie um personagem no saguão da mesa.'}
            </p>
          </header>
          {!mine ? (
            <div className="text-muted flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Carregando seus personagens…
            </div>
          ) : mine.length === 0 ? (
            <div className="border-border bg-surface flex flex-col items-center gap-3 rounded-2xl border p-10 text-center">
              <ScrollText className="text-accent size-8" />
              <p className="font-medium">Nenhum personagem ainda.</p>
              <p className="text-muted max-w-sm text-sm">
                Abra uma mesa num dos seus Portais e escolha “Novo personagem”.
              </p>
            </div>
          ) : (
            groups.map((g) => (
              <section key={g.name} aria-label={g.name} className="flex flex-col gap-3">
                <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
                  {g.name}
                </h2>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
                  {g.list.map((c) => (
                    <CharacterCard key={c.id} character={c} showTable />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </main>
    </div>
  )
}

/** A character in a list: portrait, name, sheet, status and the seat bar. */
export function CharacterCard({
  character: c,
  showTable = false,
  showOwner = false,
}: {
  character: CharacterSummary
  showTable?: boolean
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
            {showTable && c.table ? ` · ${c.table.name}` : ''}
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
      <Heart className={compact ? 'size-3 text-[#e0675a]' : 'size-3.5 text-[#e0675a]'} />
      <div className="bg-surface-3 h-1.5 flex-1 overflow-hidden rounded-full">
        <div
          className="h-full rounded-full bg-[#c2412f] transition-[width]"
          style={{ width: `${pct * 100}%` }}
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
  const backLabel =
    back?.name === 'characters'
      ? 'Personagens'
      : back?.name === 'portal'
        ? 'Voltar à mesa'
        : 'Voltar'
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
