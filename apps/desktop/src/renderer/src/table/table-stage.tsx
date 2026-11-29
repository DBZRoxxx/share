import {
  useParticipants,
  useRoomContext,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react'
import {
  canPublish,
  canRunTable,
  canSendNote,
  TABLE_SYSTEMS,
  TABLE_TAG_ATTR,
  type TableDetail,
  type TableTag,
} from '@share/shared/table'
import { Track, type Participant } from 'livekit-client'
import { Feather, ImageOff, Play, ScrollText, Settings, Square } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { usePortalUi } from '@/portal/portal-ui'
import type { ChatBackend } from '@/room/chat-context'
import { ChatProvider } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { ControlBar } from '@/room/control-bar'
import { displayName, MediaTile } from '@/room/media-tile'
import { useRoomUi } from '@/room/room-ui'
import type { ScreenShareController } from '@/room/screen-share'
import { SidePanel } from '@/room/side-panel'
import { useRoomChatBackend } from '@/room/use-chat'
import { SeatBar } from '@/screens/characters'
import { SessionSheet, useSeatBars } from '@/sheets/table-characters'
import { useCall } from '@/stores/call'
import { useTableCharacters } from '@/stores/sheets'
import { useTables } from '@/stores/tables'
import { DicePanel } from './dice-panel'
import { elapsed, sessionsPlayed } from './format'
import { NoteComposer, NotesStack, writeNote } from './notes'

/** Someone's tag at the mesa: the call's attribute (updated live), else the mesa's list. */
function tagOf(p: Participant, table: TableDetail): TableTag {
  const live = p.attributes[TABLE_TAG_ATTR] as TableTag | undefined
  return live ?? table.members.find((m) => m.userId === p.identity)?.tag ?? 'espectador'
}

/**
 * The mesa while playing (B1): the Mestre at the head, the Jogadores around a
 * felt table with the scene in the middle, spectators watching from the side.
 */
export function TableStage({
  table,
  chat,
  controller,
}: {
  table: TableDetail
  chat: ChatBackend
  controller: ScreenShareController
}) {
  const participants = useParticipants()
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  })
  const screens = useTracks([Track.Source.ScreenShare])
  const byIdentity = useMemo(
    () => new Map(cameras.map((t) => [t.participant.identity, t])),
    [cameras],
  )
  const seated = (tag: TableTag) =>
    participants
      .filter((p) => tagOf(p, table) === tag)
      .sort((a, b) => displayName(a).localeCompare(displayName(b)))
  const mestres = seated('mestre')
  const jogadores = seated('jogador')
  const watching = seated('espectador')
  const screen = screens[0]
  const roomChat = useRoomChatBackend(
    useRoomContext(),
    useCall((s) => s.target?.roomId ?? ''),
    table.name,
  )
  const panel = useRoomUi((s) => s.panel)
  const showCallPanel = panel === 'music' || panel === 'people'
  const [tab, setTab] = useState<'chat' | 'dice' | 'sheet'>('chat')
  const bars = useSeatBars(table.channelId)
  const hasSheets = useTableCharacters(table.channelId).length > 0
  const mayNote = table.members.some(
    (m) => m.userId !== table.me?.userId && canSendNote(table.me, [m]),
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TableHeader
        table={table}
        mayNote={mayNote}
        sheetOpen={tab === 'sheet' && !showCallPanel}
        onSheet={hasSheets ? () => setTab((t) => (t === 'sheet' ? 'chat' : 'sheet')) : undefined}
      />
      <div className="flex min-h-0 flex-1">
        <div className="bg-wood/40 relative flex min-w-0 flex-1 flex-col p-4">
          <div className="border-wood bg-felt relative flex min-h-0 flex-1 flex-col gap-3 rounded-[48px] border-[10px] p-4 shadow-[inset_0_0_60px_rgba(0,0,0,0.45)]">
            <SeatRow
              label="Cabeceira · Mestre"
              people={mestres}
              tracks={byIdentity}
              bars={bars}
              empty="O Mestre ainda não sentou."
            />
            <div className="relative flex min-h-0 flex-1 items-center justify-center">
              {screen ? (
                <div className="h-full w-full max-w-4xl">
                  <MediaTile trackRef={screen} variant="main" doubleClick="fullscreen" />
                </div>
              ) : (
                <Scene table={table} />
              )}
            </div>
            <SeatRow
              label="Jogadores"
              people={jogadores}
              tracks={byIdentity}
              bars={bars}
              empty="Nenhum jogador na mesa ainda."
            />
          </div>
          {watching.length > 0 && (
            <p className="text-muted mt-2 truncate text-center text-xs">
              Assistindo: {watching.map(displayName).join(', ')}
            </p>
          )}
          <NotesStack table={table} />
        </div>

        {showCallPanel ? (
          <SidePanel chat={roomChat} />
        ) : (
          <aside
            className={cn(
              'border-border bg-surface flex shrink-0 flex-col border-l transition-[width]',
              tab === 'sheet' ? 'w-[440px]' : 'w-80',
            )}
          >
            <div className="bg-surface-2 m-3 mb-2 flex rounded-xl p-1" role="tablist">
              {(hasSheets ? (['chat', 'dice', 'sheet'] as const) : (['chat', 'dice'] as const)).map(
                (t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={cn(
                      'flex-1 rounded-lg py-1.5 text-sm font-medium',
                      tab === t ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
                    )}
                  >
                    {t === 'chat' ? 'Chat' : t === 'dice' ? 'Dados' : 'Ficha'}
                  </button>
                ),
              )}
            </div>
            {tab === 'chat' ? (
              <ChatProvider value={chat}>
                <ChatPanel />
              </ChatProvider>
            ) : tab === 'dice' ? (
              <DicePanel table={table} />
            ) : (
              <SessionSheet table={table} />
            )}
          </aside>
        )}
      </div>
      <ControlBar
        controller={controller}
        onLeave={() => useCall.getState().leave()}
        leaveLabel="Sair da mesa"
        hideLayout
        watchOnly={
          canPublish(table.me)
            ? undefined
            : 'Espectadores assistem e escrevem no chat. O Mestre pode te sentar à mesa como Jogador.'
        }
      />
      <NoteComposer table={table} />
    </div>
  )
}

function TableHeader({
  table,
  mayNote,
  sheetOpen,
  onSheet,
}: {
  table: TableDetail
  mayNote: boolean
  sheetOpen: boolean
  onSheet?: () => void
}) {
  const now = useNow(30_000)
  const runs = canRunTable(table.me)
  const live = table.session.startedAt
  const act = (fn: () => Promise<TableDetail>) =>
    fn()
      .then((d) => useTables.getState().set(d))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Não deu certo.'))
  return (
    <header className="border-border flex h-12 shrink-0 items-center gap-3 border-b px-4">
      <h1 className="font-display truncate text-lg font-bold">{table.name}</h1>
      {live ? (
        <span className="bg-success/15 text-success rounded-full px-2.5 py-0.5 text-xs font-semibold">
          Sessão {table.session.number} · {elapsed(live, now)}
        </span>
      ) : (
        <span className="text-muted text-xs">
          {table.session.number ? sessionsPlayed(table.session.number) : 'Primeira sessão'}
        </span>
      )}
      <span className="text-muted hidden truncate text-xs lg:inline">
        {table.systems.map((s) => TABLE_SYSTEMS[s].name).join(' · ')}
      </span>
      <div className="ml-auto flex items-center gap-2">
        {onSheet && (
          <Button size="sm" variant={sheetOpen ? 'secondary' : 'ghost'} onClick={onSheet}>
            <ScrollText /> {table.me?.tag === 'mestre' ? 'Fichas' : 'Sua ficha'}
          </Button>
        )}
        {mayNote && (
          <Button size="sm" variant="ghost" onClick={() => writeNote()}>
            <Feather /> Sussurrar
          </Button>
        )}
        {runs &&
          (live ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void act(() => tableApi.session(table.channelId, 'end'))}
            >
              <Square /> Encerrar sessão
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              onClick={() => void act(() => tableApi.session(table.channelId, 'start'))}
            >
              <Play /> Iniciar sessão
            </Button>
          ))}
        <Tooltip content="Configurar a mesa">
          <button
            type="button"
            aria-label="Configurar a mesa"
            onClick={() => usePortalUi.getState().set({ tableSettings: table.channelId })}
            className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg"
          >
            <Settings className="size-4" />
          </button>
        </Tooltip>
      </div>
    </header>
  )
}

function SeatRow({
  label,
  people,
  tracks,
  bars,
  empty,
}: {
  label: string
  people: Participant[]
  tracks: Map<string, TrackReferenceOrPlaceholder>
  /** Seat bars (life) the user may see: their own; every one for the Mestre. */
  bars: ReturnType<typeof useSeatBars>
  empty: string
}) {
  return (
    <section aria-label={label} className="flex shrink-0 flex-col items-center gap-1.5">
      <p className="text-parchment/70 text-[10px] font-semibold tracking-[0.2em] uppercase">
        {label}
      </p>
      {people.length === 0 ? (
        <p className="text-parchment/50 py-6 text-xs italic">{empty}</p>
      ) : (
        <div className="flex max-w-full flex-wrap justify-center gap-3">
          {people.map((p) => {
            const ref = tracks.get(p.identity)
            const bar = bars.get(p.identity)
            return (
              <div key={p.identity} className="flex w-48 flex-col gap-1 xl:w-56">
                <div className="aspect-video overflow-hidden rounded-2xl shadow-lg shadow-black/40">
                  {ref && <MediaTile trackRef={ref} variant="strip" doubleClick="fullscreen" />}
                </div>
                {bar && (
                  <div className="bg-bg/70 rounded-full px-2 py-0.5" title={bar.name}>
                    <SeatBar seat={bar} compact />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function Scene({ table }: { table: TableDetail }) {
  if (!table.scene.url) {
    return (
      <div className="text-parchment/60 flex flex-col items-center gap-2 text-center text-sm">
        <ImageOff className="size-8" />
        {canRunTable(table.me)
          ? 'Escolha uma imagem de cena em Configurar a mesa.'
          : 'O Mestre ainda não mostrou a cena.'}
      </div>
    )
  }
  return (
    <figure className="flex h-full max-h-full flex-col items-center justify-center gap-2">
      <img
        src={table.scene.url}
        alt={table.scene.caption || 'Cena'}
        className="min-h-0 max-w-full flex-1 rounded-xl object-contain shadow-2xl shadow-black/50"
        draggable={false}
      />
      {table.scene.caption && (
        <figcaption className="font-display text-parchment text-sm">
          Cena: {table.scene.caption}
        </figcaption>
      )}
    </figure>
  )
}

/** The current time, refreshed every `ms` (for the session clock). */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}
