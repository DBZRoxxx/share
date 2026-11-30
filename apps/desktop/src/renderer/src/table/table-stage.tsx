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
  Camera,
  CameraOff,
  ExternalLink,
  Feather,
  Maximize,
  MessageCircle,
  Mic,
  MicOff,
  Minimize,
  PhoneOff,
  X,
  RotateCw,
  ScrollText,
  Settings,
  Swords,
  DoorOpen,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usePortalUi } from '@/portal/portal-ui'
import type { ChatBackend } from '@/room/chat-context'
import { ChatProvider } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { ControlBar, useMediaToggles } from '@/room/control-bar'
import { MediaTile } from '@/room/media-tile'
import { useRoomUi } from '@/room/room-ui'
import type { ScreenShareController } from '@/room/screen-share'
import { SidePanel } from '@/room/side-panel'
import { useRoomChatBackend } from '@/room/use-chat'
import { FoundrySlot } from '@/foundry/foundry-host'
import { SessionSheet, useSeatBars } from '@/sheets/table-characters'
import { useCall } from '@/stores/call'
import { useFoundry } from '@/stores/foundry'
import { useTableCharacters } from '@/stores/sheets'
import { DicePanel } from './dice-panel'
import { AroundTable, type Spot } from './table-seats'
import { NoteComposer, writeNote } from './notes'

/**
 * The mesa while playing (B1): the Jogadores in a column on the left in seat
 * order, Foundry or a shared screen on the felt in the middle using the whole
 * height, and the Mestre in the top right corner over the chat.
 */
export function TableStage({
  table,
  chat,
  controller,
  onLobby,
}: {
  table: TableDetail
  chat: ChatBackend
  controller: ScreenShareController
  /** Shows the mesa's lobby (next session, characters) without leaving the call. */
  onLobby: () => void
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
  const foundryOn = !!table.foundry
  const full = useFoundry((s) => s.fullscreen) && foundryOn
  useWindowFullscreen(full)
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
  // The spotlight: a camera or a shared screen in the middle, instead of Foundry.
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

  // The side panel sits under the Mestre, in the top right corner of the mesa.
  const panel = showCallPanel ? (
    <SidePanel chat={roomChat} onChat={() => showAside('chat')} groupOf={peopleGroups} />
  ) : asideShown ? (
    <aside
      className={cn(
        'border-border bg-surface flex shrink-0 flex-col border-l transition-[width]',
        tab === 'sheet' ? 'w-[440px]' : 'w-80',
      )}
    >
      <div className="m-3 mb-2 flex items-center gap-1">
        <div className="bg-surface-2 flex flex-1 rounded-xl p-1" role="tablist">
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
  ) : null

  const play = (
    <div className="flex min-h-0 flex-1">
      <AroundTable
        table={table}
        participants={participants}
        tracks={byIdentity}
        screens={screensBy}
        bars={bars}
        spot={spotTrack ? spot : null}
        onSpot={toggleSpot}
        side={panel}
        footer={
          full ? (
            <FullscreenControls
              table={table}
              chat={{ active: asideShown && tab === 'chat', toggle: toggleChat }}
            />
          ) : undefined
        }
      >
        {spotTrack ? (
          <div className="absolute inset-1.5 overflow-hidden rounded-[18px]">
            <div className="h-full w-full [&>*]:h-full">
              <MediaTile trackRef={spotTrack} variant="main" doubleClick="fullscreen" />
            </div>
            {foundryOn ? (
              // The game waits in the corner, like one more thing to put in the middle.
              <button
                type="button"
                onClick={() => setSpot(null)}
                className="border-wood bg-felt text-parchment absolute right-3 bottom-3 z-10 flex w-48 flex-col items-center gap-1 rounded-2xl border-4 px-3 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.6)] transition hover:scale-[1.03] hover:brightness-110 xl:w-56"
              >
                <Swords className="size-6" />
                <span className="font-display text-sm font-bold">Foundry</span>
                <span className="text-parchment/70 text-xs">Clique para voltar ao jogo</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSpot(null)}
                className="bg-bg/80 text-fg hover:bg-bg absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
              >
                <X className="size-3.5" />
                Tirar do destaque
              </button>
            )}
          </div>
        ) : foundryOn ? (
          <FoundrySlot className="h-full w-full" />
        ) : firstScreen ? (
          <div className="h-full w-full max-w-4xl">
            <MediaTile trackRef={firstScreen} variant="main" doubleClick="fullscreen" />
          </div>
        ) : (
          <EmptyFelt table={table} />
        )}
      </AroundTable>
    </div>
  )

  if (full) {
    // Over the whole window (title bar and Portal sidebar too); Esc leaves.
    return createPortal(
      <div className="bg-bg fixed inset-0 z-[5] flex flex-col">
        {play}
        <NoteComposer table={table} />
      </div>,
      document.body,
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TableHeader
        table={table}
        mayNote={mayNote}
        sheetOpen={tab === 'sheet' && asideShown}
        onSheet={hasSheets ? openSheet : undefined}
        onLobby={onLobby}
      />
      {play}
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
  onLobby,
}: {
  table: TableDetail
  mayNote: boolean
  sheetOpen: boolean
  onSheet?: () => void
  onLobby: () => void
}) {
  return (
    <header className="border-border flex h-12 shrink-0 items-center gap-3 border-b px-4">
      <h1 className="font-display truncate text-lg font-bold">{table.name}</h1>
      <span className="text-muted hidden truncate text-xs lg:inline">
        {table.systems.map((s) => TABLE_SYSTEMS[s].name).join(' · ')}
      </span>
      <div className="ml-auto flex items-center gap-2">
        {table.foundry && <FoundryControls table={table} />}
        <Tooltip content="Próxima sessão, presença e personagens, sem sair da chamada">
          <Button size="sm" variant="ghost" onClick={onLobby}>
            <DoorOpen /> Saguão
          </Button>
        </Tooltip>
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

/** Full screen, reload, open outside. */
function FoundryControls({ table }: { table: TableDetail }) {
  const controls = useFoundry((s) => s.controls)
  const icon =
    'text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg'
  return (
    <div className="flex items-center gap-1">
      <Tooltip content="Tela cheia: a mesa ocupa a tela inteira">
        <button
          type="button"
          aria-label="Tela cheia"
          onClick={() => useFoundry.getState().setFullscreen(true)}
          className={icon}
        >
          <Maximize className="size-4" />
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
    </div>
  )
}

/** The felt with nothing on it: no Foundry configured and nobody sharing a screen. */
function EmptyFelt({ table }: { table: TableDetail }) {
  return (
    <div className="text-parchment/60 flex max-w-sm flex-col items-center gap-2 text-center text-sm">
      <Swords className="size-8" />
      {canRunTable(table.me)
        ? 'Cole o endereço do Foundry em Configurar a mesa › Foundry e ele abre aqui, no meio da mesa.'
        : 'O Mestre ainda não ligou o Foundry nesta mesa.'}
    </div>
  )
}

/**
 * Puts the window in full screen while the mesa is (and back when it leaves,
 * or the mesa closes). Esc or leaving full screen another way ends it.
 */
function useWindowFullscreen(on: boolean) {
  useEffect(() => {
    if (!on) return
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => undefined)
    }
    const end = () => useFoundry.getState().setFullscreen(false)
    const onChange = () => {
      if (!document.fullscreenElement) end()
    }
    const onKey = (e: KeyboardEvent) => {
      // Esc first closes whatever dialog is open.
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) end()
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('keydown', onKey)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    }
  }, [on])
  // Leaving the mesa leaves full screen.
  useEffect(() => () => useFoundry.getState().setFullscreen(false), [])
}

/** The call's buttons under the cameras, in full screen. */
function FullscreenControls({
  table,
  chat,
}: {
  table: TableDetail
  chat: { active: boolean; toggle: () => void }
}) {
  const media = useMediaToggles()
  const button = (active?: boolean, danger?: boolean) =>
    cn(
      'flex size-9 items-center justify-center rounded-xl transition-colors disabled:opacity-60 [&_svg]:size-4',
      danger
        ? 'bg-danger/15 text-danger hover:bg-danger/25'
        : active
          ? 'bg-accent text-accent-fg hover:bg-accent-hover'
          : 'bg-surface-2 text-fg hover:bg-surface-3',
    )
  return (
    <div className="bg-surface/90 flex shrink-0 items-center justify-center gap-1.5 rounded-xl p-1.5">
      {canPublish(table.me) && (
        <>
          <Tooltip
            content={media.isMicrophoneEnabled ? 'Desligar microfone' : 'Ligar microfone'}
            shortcut="Ctrl+Shift+M"
          >
            <button
              type="button"
              aria-label={media.isMicrophoneEnabled ? 'Desligar microfone' : 'Ligar microfone'}
              aria-pressed={media.isMicrophoneEnabled}
              disabled={media.busy === 'mic'}
              onClick={() => void media.toggleMic()}
              className={button(media.isMicrophoneEnabled)}
            >
              {media.isMicrophoneEnabled ? <Mic /> : <MicOff />}
            </button>
          </Tooltip>
          <Tooltip
            content={media.isCameraEnabled ? 'Desligar câmera' : 'Ligar câmera'}
            shortcut="Ctrl+Shift+V"
          >
            <button
              type="button"
              aria-label={media.isCameraEnabled ? 'Desligar câmera' : 'Ligar câmera'}
              aria-pressed={media.isCameraEnabled}
              disabled={media.busy === 'camera'}
              onClick={() => void media.toggleCamera()}
              className={button(media.isCameraEnabled)}
            >
              {media.isCameraEnabled ? <Camera /> : <CameraOff />}
            </button>
          </Tooltip>
        </>
      )}
      <Tooltip content={chat.active ? 'Esconder o chat' : 'Chat e dados'}>
        <button
          type="button"
          aria-label={chat.active ? 'Esconder o chat' : 'Chat e dados'}
          aria-pressed={chat.active}
          onClick={chat.toggle}
          className={button(chat.active)}
        >
          <MessageCircle />
        </button>
      </Tooltip>
      <Tooltip content="Sair da tela cheia" shortcut="Esc">
        <button
          type="button"
          aria-label="Sair da tela cheia"
          onClick={() => useFoundry.getState().setFullscreen(false)}
          className={button()}
        >
          <Minimize className="size-4" />
        </button>
      </Tooltip>
      <Tooltip content="Sair da mesa">
        <button
          type="button"
          aria-label="Sair da mesa"
          onClick={() => useCall.getState().leave()}
          className={button(false, true)}
        >
          <PhoneOff />
        </button>
      </Tooltip>
    </div>
  )
}
