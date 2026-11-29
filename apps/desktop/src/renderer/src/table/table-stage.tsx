import { useParticipants, useRoomContext, useTracks } from '@livekit/components-react'
import {
  canPublish,
  canRunTable,
  canSendNote,
  TABLE_SYSTEMS,
  type TableDetail,
} from '@share/shared/table'
import { Track } from 'livekit-client'
import {
  ExternalLink,
  Feather,
  ImageOff,
  Maximize2,
  X,
  Minimize2,
  Play,
  RotateCw,
  ScrollText,
  Settings,
  Square,
} from 'lucide-react'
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
import { MediaTile } from '@/room/media-tile'
import { useRoomUi } from '@/room/room-ui'
import type { ScreenShareController } from '@/room/screen-share'
import { SidePanel } from '@/room/side-panel'
import { useRoomChatBackend } from '@/room/use-chat'
import { FoundrySlot } from '@/foundry/foundry-host'
import {
  canStartHere,
  defaultWorld,
  startLocalFoundry,
  useLocalFoundry,
} from '@/foundry/local-foundry'
import { SessionSheet, useSeatBars } from '@/sheets/table-characters'
import { useCall } from '@/stores/call'
import { useFoundry } from '@/stores/foundry'
import { useTableCharacters } from '@/stores/sheets'
import { useTables } from '@/stores/tables'
import { DicePanel } from './dice-panel'
import { AroundTable, type Spot } from './table-seats'
import { elapsed, sessionsPlayed } from './format'
import { NoteComposer, writeNote } from './notes'

/**
 * The mesa while playing (B1): the Mestre's portrait at the head, each
 * Jogador's at their fixed seat, and Foundry, the scene or a shared screen on
 * the felt in the middle.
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
  const id = table.channelId
  const participants = useParticipants()
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  })
  const screenTracks = useTracks([Track.Source.ScreenShare])
  const byIdentity = useMemo(
    () => new Map(cameras.map((t) => [t.participant.identity, t])),
    [cameras],
  )
  const screensBy = useMemo(
    () => new Map(screenTracks.map((t) => [t.participant.identity, t])),
    [screenTracks],
  )
  const roomChat = useRoomChatBackend(
    useRoomContext(),
    useCall((s) => s.target?.roomId ?? ''),
    table.name,
  )
  const roomPanel = useRoomUi((s) => s.panel)
  const showCallPanel = roomPanel === 'music' || roomPanel === 'people'
  const [tab, setTab] = useState<'chat' | 'dice' | 'sheet'>('chat')
  const bars = useSeatBars(id)
  const foundryView = useFoundry((s) => s.view[id] ?? 'foundry')
  const foundryOn = !!table.foundry && foundryView === 'foundry'
  const expandedFlag = useFoundry((s) => !!s.expanded[id])
  const expanded = foundryOn && expandedFlag
  const hasSheets = useTableCharacters(id).length > 0
  // Share's chat, dice and sheets stay next to the mesa (Foundry is only the VTT).
  const asideHidden = useFoundry((s) => !!s.asideHidden[id])
  const asideShown = !showCallPanel && !asideHidden
  const showAside = (next: 'chat' | 'dice' | 'sheet') => {
    useRoomUi.getState().setPanel(null)
    useFoundry.getState().setAsideHidden(id, false)
    setTab(next)
  }
  const toggleChat = () => {
    if (asideShown && tab === 'chat') useFoundry.getState().setAsideHidden(id, true)
    else showAside('chat')
  }
  const openSheet = () => {
    if (asideShown && tab === 'sheet') setTab('chat')
    else showAside('sheet')
  }
  // The spotlight: a camera or a shared screen in the middle, instead of Foundry or the scene.
  const [spot, setSpot] = useState<Spot | null>(null)
  const spotTrack = spot
    ? spot.source === 'screen'
      ? screensBy.get(spot.identity)
      : byIdentity.get(spot.identity)
    : undefined
  const toggleSpot = (next: Spot) =>
    setSpot((cur) =>
      cur && cur.identity === next.identity && cur.source === next.source ? null : next,
    )
  const tagByUser = useMemo(() => new Map(table.members.map((m) => [m.userId, m.tag])), [table])
  const peopleGroups = useMemo(
    () => ({
      order: ['Mestre', 'Players', 'Espectadores'],
      of: (p: { identity: string }) => {
        const tag = tagByUser.get(p.identity)
        return tag === 'mestre' ? 'Mestre' : tag === 'jogador' ? 'Players' : 'Espectadores'
      },
    }),
    [tagByUser],
  )
  const mayNote = table.members.some(
    (m) => m.userId !== table.me?.userId && canSendNote(table.me, [m]),
  )
  const firstScreen = screenTracks[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TableHeader
        table={table}
        mayNote={mayNote}
        sheetOpen={tab === 'sheet' && asideShown}
        onSheet={hasSheets ? openSheet : undefined}
      />
      <div className="flex min-h-0 flex-1">
        <AroundTable
          table={table}
          participants={participants}
          tracks={byIdentity}
          screens={screensBy}
          bars={bars}
          spot={spotTrack ? spot : null}
          onSpot={toggleSpot}
          hideSeats={expanded}
        >
          {spotTrack ? (
            <div className="absolute inset-1.5 overflow-hidden rounded-[18px]">
              <div className="h-full w-full [&>*]:h-full">
                <MediaTile trackRef={spotTrack} variant="main" doubleClick="fullscreen" />
              </div>
              <button
                type="button"
                onClick={() => setSpot(null)}
                className="bg-bg/80 text-fg hover:bg-bg absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
              >
                <X className="size-3.5" />
                {foundryOn ? 'Voltar ao Foundry' : 'Tirar do destaque'}
              </button>
            </div>
          ) : foundryOn ? (
            <FoundrySlot className="h-full w-full" />
          ) : firstScreen ? (
            <div className="h-full w-full max-w-4xl">
              <MediaTile trackRef={firstScreen} variant="main" doubleClick="fullscreen" />
            </div>
          ) : (
            <Scene table={table} />
          )}
        </AroundTable>

        {showCallPanel ? (
          <SidePanel chat={roomChat} onChat={() => showAside('chat')} groupOf={peopleGroups} />
        ) : !asideShown ? null : (
          <aside
            className={cn(
              'border-border bg-surface flex shrink-0 flex-col border-l transition-[width]',
              tab === 'sheet' ? 'w-[440px]' : 'w-80',
            )}
          >
            <div className="m-3 mb-2 flex items-center gap-1">
              <div className="bg-surface-2 flex flex-1 rounded-xl p-1" role="tablist">
                {(hasSheets
                  ? (['chat', 'dice', 'sheet'] as const)
                  : (['chat', 'dice'] as const)
                ).map((t) => (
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
                ))}
              </div>
              <button
                type="button"
                aria-label="Fechar o painel"
                onClick={() => useFoundry.getState().setAsideHidden(id, true)}
                className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1.5"
              >
                <X className="size-4" />
              </button>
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
        chat={{ active: asideShown && tab === 'chat', toggle: toggleChat }}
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
  const local = useLocalFoundry(table.foundry)
  /** Starting a session with this computer's Foundry closed: offer to open it. */
  const startSession = async () => {
    await act(() => tableApi.session(table.channelId, 'start'))
    const status = await local.check()
    if (!table.foundry || !status || !canStartHere(status)) return
    const world = defaultWorld(table.channelId, status)
    const title = status.worlds.find((w) => w.id === world)?.title
    toast('O Foundry deste computador está fechado.', {
      id: `foundry-start-${table.channelId}`,
      duration: 20_000,
      description: title ? `Abrir no mundo ${title}?` : 'Abrir agora?',
      action: {
        label: 'Abrir o Foundry',
        onClick: () =>
          void startLocalFoundry(table.channelId, table.foundry!.url, world).then((ok) => {
            if (ok) useFoundry.getState().controls?.home()
          }),
      },
    })
  }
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
        {table.foundry && <FoundryControls table={table} />}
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
            <Button size="sm" variant="primary" onClick={() => void startSession()}>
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

/** Foundry or the scene in the middle, Foundry over the whole stage, reload, open outside. */
function FoundryControls({ table }: { table: TableDetail }) {
  const id = table.channelId
  const view = useFoundry((s) => s.view[id] ?? 'foundry')
  const expanded = useFoundry((s) => !!s.expanded[id])
  const controls = useFoundry((s) => s.controls)
  const icon =
    'text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg'
  return (
    <div className="flex items-center gap-1">
      <div className="bg-surface-2 flex rounded-lg p-0.5" role="tablist" aria-label="Meio da mesa">
        {(['foundry', 'scene'] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => useFoundry.getState().setView(id, v)}
            className={cn(
              'h-7 rounded-md px-2.5 text-xs font-semibold',
              view === v ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
            )}
          >
            {v === 'foundry' ? 'Foundry' : 'Cena'}
          </button>
        ))}
      </div>
      {view === 'foundry' && (
        <>
          <Tooltip
            content={
              expanded
                ? 'Mostrar as câmeras em volta da mesa'
                : 'Só o Foundry (esconder as câmeras)'
            }
          >
            <button
              type="button"
              aria-label={
                expanded
                  ? 'Mostrar as câmeras em volta da mesa'
                  : 'Só o Foundry (esconder as câmeras)'
              }
              onClick={() => useFoundry.getState().toggleExpanded(id)}
              className={icon}
            >
              {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </button>
          </Tooltip>
          <Tooltip content="Recarregar o Foundry">
            <button
              type="button"
              aria-label="Recarregar o Foundry"
              disabled={!controls}
              onClick={() => controls?.reload()}
              className={icon}
            >
              <RotateCw className="size-4" />
            </button>
          </Tooltip>
          <Tooltip content={`Abrir no navegador (${table.foundry?.label ?? ''})`}>
            <button
              type="button"
              aria-label="Abrir o Foundry no navegador"
              onClick={() => {
                if (table.foundry) void window.share.app.openExternal(table.foundry.url)
              }}
              className={icon}
            >
              <ExternalLink className="size-4" />
            </button>
          </Tooltip>
        </>
      )}
    </div>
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
