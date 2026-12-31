import { canPublish, type TableDetail } from '@share/shared/table'
import { Plus, ScrollText } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/stores/auth'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'
import { openSheets, useTableUi } from '@/stores/table-ui'
import { CharacterCard } from './character-card'
import { seatBars } from './sheet-list'

/** Loads the mesa's sheets and the characters the user may see there. */
export function useTableFichas(channelId: string) {
  useEffect(() => {
    const s = useSheets.getState()
    void s.loadTableSheets(channelId)
    void s.loadTableCharacters(channelId)
  }, [channelId])
}

/** The user's characters at a mesa, and whether there is a sheet to make one with. */
function useMySheets(channelId: string) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const mine = useTableCharacters(channelId).filter((c) => c.ownerId === myId)
  const published = useTableSheets(channelId).some((s) => s.state === 'published')
  // Until the characters arrive, nobody is told to create what they may have.
  const loaded = useSheets((s) => !!s.tableCharacters[channelId])
  return { mine, loaded, published }
}

const create = (channelId: string) => useTableUi.getState().setCreating(channelId)

/**
 * The mesa's sheet button: "Criar ficha" for a Jogador who has none and could
 * make one, otherwise a way to the sheets. Null for Espectadores.
 */
export function useSheetEntry(table: TableDetail): { label: string; create: boolean } | null {
  const { mine, loaded, published } = useMySheets(table.channelId)
  if (!canPublish(table.me)) return null
  if (table.me?.tag === 'mestre') return { label: 'Fichas', create: false }
  const first = loaded && !mine.length && published
  return { label: first ? 'Criar ficha' : 'Sua ficha', create: first }
}

/** The life bar of each Jogador the user may see (their own; every one for the Mestre). */
export function useSeatBars(table: TableDetail) {
  const characters = useTableCharacters(table.channelId)
  return useMemo(() => seatBars(characters, table.members), [characters, table.members])
}

/** "Seus personagens" in the mesa's lobby; for the Mestre, theirs and then the Jogadores'. */
export function LobbyCharacters({ table }: { table: TableDetail }) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const characters = useTableCharacters(table.channelId)
  const { mine, loaded, published } = useMySheets(table.channelId)
  const isMestre = table.me?.tag === 'mestre'
  const others = isMestre
    ? characters
        .filter((c) => c.ownerId !== myId)
        .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
    : []
  const waiting = others.filter((c) => c.status === 'pending').length
  const ownTitle = isMestre ? 'Fichas do Mestre' : 'Seus personagens'
  const mayCreate = loaded && canPublish(table.me) && published

  return (
    <>
      <section aria-label={ownTitle} className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            {ownTitle}
          </h2>
          {isMestre && characters.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => openSheets(table.channelId)}
            >
              <ScrollText /> Abrir todas as fichas
            </Button>
          )}
          {mayCreate && mine.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className={isMestre ? undefined : 'ml-auto'}
              onClick={() => create(table.channelId)}
            >
              <Plus /> {isMestre ? 'Nova ficha' : 'Novo personagem'}
            </Button>
          )}
        </div>
        {mine.length ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {mine.map((c) => (
              <CharacterCard key={c.id} character={c} ofMestre={isMestre} />
            ))}
          </div>
        ) : mayCreate ? (
          <div className="border-accent/50 bg-accent/10 flex flex-wrap items-center gap-3 rounded-2xl border p-4">
            <ScrollText className="text-accent size-6 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">
                {isMestre ? 'Crie fichas para a mesa' : 'Você ainda não tem ficha nesta mesa'}
              </p>
              <p className="text-muted text-xs">
                {isMestre
                  ? 'Para os seus NPCs ou já prontas para um jogador.'
                  : 'Crie a sua para jogar e rolar os dados por ela.'}
              </p>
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
        <section aria-label="Fichas dos jogadores" className="flex flex-col gap-2">
          <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
            Fichas dos jogadores — {others.length}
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
