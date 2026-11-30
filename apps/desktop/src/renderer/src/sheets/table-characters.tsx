import type { CharacterSummary } from '@share/shared/sheet'
import { canPublish, type TableDetail } from '@share/shared/table'
import { Plus, ScrollText } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/primitives'
import { CharacterCard } from '@/screens/characters'
import { useAuth } from '@/stores/auth'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'
import { CharacterSheet } from './character-sheet'
import { NewCharacterDialog } from './new-character'

/** Loads the mesa's sheets and the characters the user may see there. */
export function useTableFichas(channelId: string) {
  useEffect(() => {
    const s = useSheets.getState()
    void s.loadTableSheets(channelId)
    void s.loadTableCharacters(channelId)
  }, [channelId])
}

/** The seat bar of each person at the mesa the user may see (their own; every one for the Mestre). */
export function useSeatBars(channelId: string) {
  const characters = useTableCharacters(channelId)
  return useMemo(() => {
    const bars = new Map<string, NonNullable<CharacterSummary['seat']> & { name: string }>()
    for (const c of characters) {
      if (c.seat && c.seat.max > 0 && !bars.has(c.ownerId))
        bars.set(c.ownerId, { ...c.seat, name: c.name })
    }
    return bars
  }, [characters])
}

/** "Seus personagens" in the mesa's lobby, and every character for the Mestre. */
export function LobbyCharacters({ table }: { table: TableDetail }) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const characters = useTableCharacters(table.channelId)
  const published = useTableSheets(table.channelId).filter((s) => s.state === 'published')
  const [creating, setCreating] = useState(false)
  const mine = characters.filter((c) => c.ownerId === myId)
  const isMestre = table.me?.tag === 'mestre'
  const others = isMestre
    ? characters
        .filter((c) => c.ownerId !== myId)
        .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
    : []
  const waiting = others.filter((c) => c.status === 'pending').length
  const mayCreate = canPublish(table.me) && published.length > 0

  return (
    <>
      <section aria-label="Seus personagens" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            Seus personagens
          </h2>
          {mayCreate && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setCreating(true)}>
              <Plus /> Novo personagem
            </Button>
          )}
        </div>
        {mine.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {mine.map((c) => (
              <CharacterCard key={c.id} character={c} />
            ))}
          </div>
        ) : (
          <p className="border-border text-muted flex items-center gap-2 rounded-xl border border-dashed px-3 py-3 text-sm">
            <ScrollText className="size-4 shrink-0" />
            {!canPublish(table.me)
              ? 'Espectadores não criam personagens. O Mestre pode te sentar como Jogador.'
              : published.length
                ? 'Nenhum ainda. Crie um com uma das fichas da mesa.'
                : 'O Mestre ainda não publicou nenhuma ficha.'}
          </p>
        )}
      </section>
      {isMestre && others.length > 0 && (
        <section aria-label="Personagens da mesa" className="flex flex-col gap-2">
          <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            Personagens da mesa — {others.length}
            {waiting > 0 && (
              <span className="bg-warning/15 text-warning ml-2 rounded-full px-2 py-0.5 normal-case">
                {waiting} aguardando você
              </span>
            )}
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {others.map((c) => (
              <CharacterCard key={c.id} character={c} showOwner />
            ))}
          </div>
        </section>
      )}
      <NewCharacterDialog table={table} open={creating} onClose={() => setCreating(false)} />
    </>
  )
}

/**
 * "Sua ficha" during a session: the sheet in the side drawer. The Mestre can
 * switch to any player's character.
 */
export function SessionSheet({ table }: { table: TableDetail }) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const characters = useTableCharacters(table.channelId)
  const chosen = useSheets((s) => s.drawer[table.channelId] ?? null)
  const ordered = useMemo(
    () => [...characters].sort((a, b) => Number(b.ownerId === myId) - Number(a.ownerId === myId)),
    [characters, myId],
  )
  const current = ordered.find((c) => c.id === chosen) ?? ordered[0] ?? null
  if (!current) {
    return (
      <div className="text-muted flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm">
        <ScrollText className="size-6" />
        Você ainda não tem personagem nesta mesa. Crie um no saguão da mesa.
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {ordered.length > 1 && (
        <div className="px-3 pb-2">
          <Select
            aria-label="Personagem"
            value={current.id}
            onValueChange={(id) => useSheets.getState().openDrawer(table.channelId, id)}
            options={ordered.map((c) => ({
              value: c.id,
              label: c.ownerId === myId ? `${c.name} (seu)` : `${c.name} · ${c.ownerName}`,
            }))}
          />
        </div>
      )}
      <CharacterSheet key={current.id} id={current.id} compact />
    </div>
  )
}
