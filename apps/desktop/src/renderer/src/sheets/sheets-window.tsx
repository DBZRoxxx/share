import type { CharacterSummary } from '@share/shared/sheet'
import { canPublish, type TableDetail } from '@share/shared/table'
import { AppWindow, Loader2, PanelTop, Plus, ScrollText, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AppToaster } from '@/components/app-toaster'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Input, Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { PopoutWindow } from '@/room/popout'
import { useAuth } from '@/stores/auth'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'
import { closeSheets, openSheets, useTableUi } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'
import { SeatBar } from './character-card'
import { CharacterSheet, StatusChip } from './character-sheet'
import { NewCharacterDialog } from './new-character'
import { groupSheets } from './sheet-list'
import { useTableFichas } from './table-characters'

/**
 * The sheets of a mesa in a window of their own: a dialog over the app or,
 * from its button, a separate window that stays open next to it (on another
 * screen, while playing). Mounted once, by the app.
 */
export function SheetsWindow() {
  const open = useTableUi((s) => s.sheets)
  const ready = useAuth((s) => s.status === 'ready')
  const channelId = open?.channelId ?? null
  const table = useTables((s) => (channelId ? (s.details[channelId] ?? null) : null))
  useEffect(() => {
    if (ready && channelId && !useTables.getState().details[channelId]) {
      void useTables.getState().load(channelId)
    }
  }, [ready, channelId])
  // Signing out closes it, for whoever signs in next.
  useEffect(() => {
    if (!ready) closeSheets()
  }, [ready])

  if (!open || !ready) return null
  const title = table ? `Fichas · ${table.name}` : 'Fichas'
  const body = table ? (
    <SheetsBody key={table.channelId} table={table} chosen={open.characterId} />
  ) : (
    <div className="flex flex-1 items-center justify-center">
      <Loader2 className="text-accent size-6 animate-spin" />
    </div>
  )

  if (open.popout) {
    return (
      <PopoutWindow
        id="sheets"
        title={`${title} — Tavernly`}
        raise={open.raise}
        onClose={closeSheets}
      >
        <div className="bg-surface text-fg flex h-full flex-col">
          <WindowBar title={title}>
            <Tooltip content="Voltar para dentro do app" side="bottom">
              <BarButton
                label="Voltar para dentro do app"
                onClick={() => useTableUi.getState().setSheetsPopout(false)}
              >
                <PanelTop />
              </BarButton>
            </Tooltip>
          </WindowBar>
          {body}
        </div>
        <AppToaster offset={16} />
      </PopoutWindow>
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && closeSheets()}>
      <DialogContent
        title={title}
        description="As fichas dos personagens desta mesa."
        hideHeader
        className="h-[calc(100vh-4rem)] w-[min(1280px,calc(100vw-4rem))] overflow-hidden"
      >
        <WindowBar title={title}>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => useTableUi.getState().setSheetsPopout(true)}
          >
            <AppWindow /> Abrir em janela separada
          </Button>
          <BarButton label="Fechar" onClick={closeSheets}>
            <X />
          </BarButton>
        </WindowBar>
        {body}
      </DialogContent>
    </Dialog>
  )
}

function WindowBar({ title, children }: { title: string; children: ReactNode }) {
  return (
    <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b pr-3 pl-5">
      <ScrollText className="text-accent size-4 shrink-0" />
      <h1 className="font-display min-w-0 flex-1 truncate font-bold">{title}</h1>
      {children}
    </header>
  )
}

function BarButton({
  label,
  children,
  ...props
}: { label: string } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4"
      {...props}
    >
      {children}
    </button>
  )
}

/** The list (search, the Mestre's, the Jogadores') beside the sheet chosen in it. */
function SheetsBody({ table, chosen }: { table: TableDetail; chosen: string | null }) {
  const channelId = table.channelId
  useTableFichas(channelId)
  const characters = useTableCharacters(channelId)
  const loaded = useSheets((s) => !!s.tableCharacters[channelId])
  const mayCreate =
    useTableSheets(channelId).some((s) => s.state === 'published') && canPublish(table.me)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const isMestre = table.me?.tag === 'mestre'
  const all = useMemo(() => groupSheets(characters, table.members), [characters, table.members])
  const found = useMemo(
    () => groupSheets(characters, table.members, search),
    [characters, table.members, search],
  )
  const inPlay = new Set(table.members.map((m) => m.characterId))
  // Without a choice: the user's character in play, or the first of the list.
  const mine = table.members.find((m) => m.userId === table.me?.userId)?.characterId
  const current =
    characters.find((c) => c.id === chosen) ??
    characters.find((c) => c.id === mine) ??
    all.mestre[0] ??
    all.players[0]?.characters[0] ??
    null
  const row = (c: CharacterSummary) => (
    <SheetRow
      key={c.id}
      character={c}
      current={c.id === current?.id}
      inPlay={inPlay.has(c.id)}
      ofMestre={all.mestre.includes(c)}
      onOpen={() => openSheets(channelId, c.id)}
    />
  )
  const total = (g: typeof all) => g.players.reduce((n, p) => n + p.characters.length, 0)
  const waiting = characters.filter((c) => c.status === 'pending').length
  const none = !found.mestre.length && !found.players.length

  return (
    <div className="flex min-h-0 flex-1">
      <aside
        aria-label="Lista de fichas"
        className="border-border flex w-72 shrink-0 flex-col gap-3 border-r pt-3"
      >
        <div className="flex flex-col gap-2 px-3">
          <label className="relative block">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              type="search"
              aria-label="Procurar ficha pelo nome do personagem"
              placeholder="Procurar personagem"
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {mayCreate && (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus /> Nova ficha
            </Button>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-3">
          {!loaded ? (
            <Loader2 className="text-accent mx-auto mt-6 size-5 animate-spin" />
          ) : none ? (
            <p className="text-muted px-2 pt-2 text-sm">
              {search.trim() && characters.length
                ? `Nenhum personagem com “${search.trim()}”.`
                : 'Nenhuma ficha ainda.'}
            </p>
          ) : isMestre ? (
            <>
              {(found.mestre.length > 0 || !search.trim()) && (
                <SheetSection title="Do Mestre" count={found.mestre.length}>
                  {found.mestre.length ? (
                    found.mestre.map(row)
                  ) : (
                    <p className="text-muted px-2 text-xs">Suas fichas e NPCs ficam aqui.</p>
                  )}
                </SheetSection>
              )}
              {(found.players.length > 0 || !search.trim()) && (
                <SheetSection title="Dos jogadores" count={total(found)} waiting={waiting}>
                  {found.players.length ? (
                    found.players.map((p) => (
                      <div key={p.userId} role="group" aria-label={p.name}>
                        <p className="text-muted truncate px-2 pt-1 pb-0.5 text-xs font-medium">
                          {p.name}
                        </p>
                        {p.characters.map(row)}
                      </div>
                    ))
                  ) : (
                    <p className="text-muted px-2 text-xs">Nenhum jogador tem ficha ainda.</p>
                  )}
                </SheetSection>
              )}
            </>
          ) : (
            <SheetSection title="Suas fichas" count={total(found) + found.mestre.length}>
              {[...found.mestre, ...found.players.flatMap((p) => p.characters)].map(row)}
            </SheetSection>
          )}
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {current ? (
          <CharacterSheet key={current.id} id={current.id} />
        ) : loaded ? (
          <div className="text-muted flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm">
            <ScrollText className="size-8" />
            <p>
              {mayCreate
                ? 'Nenhuma ficha nesta mesa ainda.'
                : !canPublish(table.me)
                  ? 'Espectadores não criam personagens. O Mestre pode te sentar como Jogador.'
                  : isMestre
                    ? 'Publique um modelo de ficha em Configurar a mesa para criar personagens.'
                    : 'O Mestre ainda não publicou nenhuma ficha. Assim que publicar, você cria a sua aqui.'}
            </p>
            {mayCreate && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus /> Criar ficha
              </Button>
            )}
          </div>
        ) : null}
      </div>
      <NewCharacterDialog
        table={table}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setSearch('')
          openSheets(channelId, id)
        }}
      />
    </div>
  )
}

function SheetSection({
  title,
  count,
  waiting = 0,
  children,
}: {
  title: string
  count: number
  waiting?: number
  children: ReactNode
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-0.5">
      <h2 className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {title} — {count}
        {waiting > 0 && (
          <span className="bg-warning/15 text-warning ml-2 rounded-full px-2 py-0.5 tracking-normal normal-case">
            {waiting} aguardando
          </span>
        )}
      </h2>
      {children}
    </section>
  )
}

function SheetRow({
  character: c,
  current,
  inPlay,
  ofMestre,
  onOpen,
}: {
  character: CharacterSummary
  current: boolean
  inPlay: boolean
  ofMestre: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      aria-current={current || undefined}
      onClick={onOpen}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left',
        current ? 'bg-surface-3' : 'hover:bg-surface-2',
      )}
    >
      <NameAvatar seed={c.id} name={c.name} size="sm" src={c.portraitUrl} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 truncate text-sm font-semibold">{c.name}</span>
          {inPlay && (
            <span className="bg-accent/15 text-accent shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold">
              {ofMestre ? 'Falando como' : 'Em jogo'}
            </span>
          )}
        </span>
        <span className="text-muted block truncate text-xs">{c.templateName}</span>
        {c.seat && c.seat.max > 0 && <SeatBar seat={c.seat} compact />}
        {!ofMestre && c.status !== 'approved' && (
          <StatusChip status={c.status} className="mt-1 inline-block" />
        )}
      </span>
    </button>
  )
}
