import type { CharacterSummary } from '@share/shared/sheet'
import { canPublish, type TableDetail } from '@share/shared/table'
import { Maximize2, Plus, ScrollText } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Select, Tooltip } from '@/components/ui/primitives'
import { CharacterCard } from '@/screens/characters'
import { useAuth } from '@/stores/auth'
import { useNav } from '@/stores/nav'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'
import { useTableUi } from '@/stores/table-ui'
import { CharacterSheet } from './character-sheet'

/** Loads the mesa's sheets and the characters the user may see there. */
export function useTableFichas(channelId: string) {
  useEffect(() => {
    const s = useSheets.getState()
    void s.loadTableSheets(channelId)
    void s.loadTableCharacters(channelId)
  }, [channelId])
}

/** The user's characters at a mesa, and the published sheets they have none with yet. */
function useMySheets(channelId: string) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const mine = useTableCharacters(channelId).filter((c) => c.ownerId === myId)
  const published = useTableSheets(channelId).filter((s) => s.state === 'published')
  // Until the characters arrive, nobody is told to create what they may have.
  const loaded = useSheets((s) => !!s.tableCharacters[channelId])
  const used = new Set(mine.map((c) => c.templateId))
  return { mine, loaded, free: published.filter((s) => !used.has(s.template.id)) }
}

const create = (channelId: string) => useTableUi.getState().setCreating(channelId)

/**
 * The mesa's sheet button: "Criar ficha" for a Jogador who has none and could
 * make one, otherwise a way to the sheets. Null for Espectadores.
 */
export function useSheetEntry(table: TableDetail): { label: string; create: boolean } | null {
  const { mine, loaded, free } = useMySheets(table.channelId)
  if (!canPublish(table.me)) return null
  if (table.me?.tag === 'mestre') return { label: 'Fichas', create: false }
  const first = loaded && !mine.length && free.length > 0
  return { label: first ? 'Criar ficha' : 'Sua ficha', create: first }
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
  const { mine, loaded, free } = useMySheets(table.channelId)
  const isMestre = table.me?.tag === 'mestre'
  const others = isMestre
    ? characters
        .filter((c) => c.ownerId !== myId)
        .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
    : []
  const waiting = others.filter((c) => c.status === 'pending').length
  const mayCreate = loaded && canPublish(table.me) && free.length > 0

  return (
    <>
      <section aria-label="Seus personagens" className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            Seus personagens
          </h2>
          {mayCreate && mine.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => create(table.channelId)}
            >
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
        ) : mayCreate ? (
          <div className="border-accent/50 bg-accent/10 flex flex-wrap items-center gap-3 rounded-2xl border p-4">
            <ScrollText className="text-accent size-6 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Você ainda não tem ficha nesta mesa</p>
              <p className="text-muted text-xs">Crie a sua para jogar e rolar os dados por ela.</p>
            </div>
            <Button variant="primary" onClick={() => create(table.channelId)}>
              <Plus /> Criar ficha
            </Button>
          </div>
        ) : (
          <p className="border-border text-muted flex items-center gap-2 rounded-xl border border-dashed px-3 py-3 text-sm">
            <ScrollText className="size-4 shrink-0" />
            {!canPublish(table.me)
              ? 'Espectadores não criam personagens. O Mestre pode te sentar como Jogador.'
              : !loaded
                ? 'Carregando…'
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
  const { free } = useMySheets(table.channelId)
  const isMestre = table.me?.tag === 'mestre'
  const chosen = useSheets((s) => s.drawer[table.channelId] ?? null)
  const ordered = useMemo(
    () => [...characters].sort((a, b) => Number(b.ownerId === myId) - Number(a.ownerId === myId)),
    [characters, myId],
  )
  const current = ordered.find((c) => c.id === chosen) ?? ordered[0] ?? null
  if (!current) {
    return (
      <div className="text-muted flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <ScrollText className="size-8" />
        <p>
          {isMestre
            ? 'Nenhum personagem nesta mesa ainda. As fichas dos jogadores aparecem aqui.'
            : free.length
              ? 'Você ainda não tem ficha nesta mesa.'
              : 'O Mestre ainda não publicou nenhuma ficha. Assim que publicar, você cria a sua aqui.'}
        </p>
        {free.length > 0 && (
          <Button
            size={isMestre ? 'sm' : 'lg'}
            variant={isMestre ? 'secondary' : 'primary'}
            onClick={() => create(table.channelId)}
          >
            <Plus /> Criar ficha
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 px-3 pb-2">
        {ordered.length > 1 ? (
          <Select
            className="min-w-0 flex-1"
            aria-label="Personagem"
            value={current.id}
            onValueChange={(id) => useSheets.getState().openDrawer(table.channelId, id)}
            options={ordered.map((c) => ({
              value: c.id,
              label: c.ownerId === myId ? `${c.name} (seu)` : `${c.name} · ${c.ownerName}`,
            }))}
          />
        ) : (
          <span className="flex-1" />
        )}
        {free.length > 0 && (
          <Tooltip content="Novo personagem">
            <button
              type="button"
              aria-label="Novo personagem"
              onClick={() => create(table.channelId)}
              className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 shrink-0 items-center justify-center rounded-lg"
            >
              <Plus className="size-4" />
            </button>
          </Tooltip>
        )}
        <Tooltip content="Abrir em tela inteira">
          <button
            type="button"
            aria-label="Abrir em tela inteira"
            onClick={() => useNav.getState().openCharacter(current.id)}
            className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 shrink-0 items-center justify-center rounded-lg"
          >
            <Maximize2 className="size-4" />
          </button>
        </Tooltip>
      </div>
      <CharacterSheet key={current.id} id={current.id} compact />
    </div>
  )
}
