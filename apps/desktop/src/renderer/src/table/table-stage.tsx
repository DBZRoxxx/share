import { useParticipants, useTracks } from '@livekit/components-react'
import { canPublish, canSendNote, TABLE_SYSTEMS, type TableDetail } from '@share/shared/table'
import { Track } from 'livekit-client'
import {
  Camera,
  CameraOff,
  DoorOpen,
  EarOff,
  Feather,
  HeadphoneOff,
  Headphones,
  Map as MapIcon,
  Maximize,
  MessageCircle,
  Mic,
  MicOff,
  Minimize,
  PhoneOff,
  Music,
  ScrollText,
  Settings,
  X,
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
import { useMediaToggles } from '@/room/media-toggles'
import { MediaTile } from '@/room/media-tile'
import { useRoomUi } from '@/room/room-ui'
import { MusicButton } from '@/room/stage'
import type {} from '@/room/screen-share'
import { WatchPartyPanel } from '@/music/watch-party-panel'
import { useSeatBars, useSheetEntry } from '@/sheets/table-characters'
import { useCall } from '@/stores/call'
import { useIsolatedIds } from '@/stores/isolation'
import { openSheets, useTableUi } from '@/stores/table-ui'
import { VttBoard } from '@/vtt/vtt-board'
import { hideAside, showAside, useAsideTab } from './aside'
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
  onLobby,
}: {
  table: TableDetail
  chat: ChatBackend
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
  const showCallPanel = useRoomUi((s) => s.musicOpen)
  const bars = useSeatBars(table)
  const full = useTableUi((s) => s.fullscreen)
  useWindowFullscreen(full)
  // Tavernly's chat and dice stay next to the map; the sheets open in their window.
  const tab = useAsideTab(id)
  const entry = useSheetEntry(table)
  const sheetsOpen = useTableUi((s) => s.sheets?.channelId === id)
  const toggleChat = () => (tab === 'chat' ? hideAside(id) : showAside(id, 'chat'))
  const sheet: SheetButtonProps | null = entry && {
    label: entry.label,
    create: entry.create,
    open: sheetsOpen,
    onClick: () => {
      if (entry.create) useTableUi.getState().setCreating(id)
      else openSheets(id)
    },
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
  // Muted by the Mestre: they only hear the other muted Jogadores.
  const isolated = useIsolatedIds()
  const meIsolated = !!table.me && isolated.has(table.me.userId)
  const mayNote = table.members.some(
    (m) => m.userId !== table.me?.userId && canSendNote(table.me, [m]),
  )

  // The side panel sits under the Mestre, in the top right corner of the mesa.
  const panel = showCallPanel ? (
    <WatchPartyPanel className="m-2 ml-0" />
  ) : tab ? (
    <aside className="border-border bg-surface flex w-80 shrink-0 flex-col border-l">
      <div className="m-3 mb-2 flex items-center gap-1">
        <div className="bg-surface-2 flex flex-1 rounded-xl p-1">
          <div className="flex flex-[2]" role="tablist">
            {(['chat', 'dice'] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => showAside(id, t)}
                className={cn(
                  'flex-1 rounded-lg py-1.5 text-sm font-medium',
                  tab === t ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
                )}
              >
                {t === 'chat' ? 'Chat' : 'Dados'}
              </button>
            ))}
          </div>
          {sheet && (
            <button
              type="button"
              title={`${sheet.label} (abre em uma janela)`}
              onClick={sheet.onClick}
              className="text-muted hover:text-fg flex-1 rounded-lg py-1.5 text-sm font-medium"
            >
              {table.me?.tag === 'mestre' ? 'Fichas' : 'Ficha'}
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Fechar o painel"
          onClick={() => hideAside(id)}
          className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1.5"
        >
          <X className="size-4" />
        </button>
      </div>
      {tab === 'chat' ? (
        <ChatProvider value={chat}>
          <ChatPanel />
        </ChatProvider>
      ) : (
        <DicePanel table={table} />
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
              chat={{ active: tab === 'chat', toggle: toggleChat }}
              sheet={sheet}
            />
          ) : undefined
        }
      >
        <VttBoard table={table} />
        {meIsolated && (
          <div
            role="status"
            className="text-parchment pointer-events-none absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/75 px-3 py-1.5 text-xs font-medium shadow-lg backdrop-blur"
          >
            <EarOff className="size-3.5 shrink-0" />O Mestre mutou você: você só ouve os outros
            jogadores mutados.
          </div>
        )}
        {spotTrack && (
          <div className="absolute inset-1.5 z-10 overflow-hidden rounded-[18px] bg-black">
            <div
              className={cn(
                'h-full w-full transition-[filter] [&>*]:h-full',
                spot && isolated.has(spot.identity) && 'grayscale',
              )}
            >
              <MediaTile trackRef={spotTrack} variant="main" clickToSpotlight={false} />
            </div>
            {/* The map waits in the corner, like one more thing to put in the middle. */}
            <button
              type="button"
              onClick={() => setSpot(null)}
              className="border-wood bg-felt text-parchment absolute right-3 bottom-3 z-10 flex w-48 flex-col items-center gap-1 rounded-2xl border-4 px-3 py-3 shadow-[0_10px_28px_rgba(0,0,0,0.6)] transition hover:scale-[1.03] hover:brightness-110 xl:w-56"
            >
              <MapIcon className="size-6" />
              <span className="font-display text-sm font-bold">Mapa</span>
              <span className="text-parchment/70 text-xs">Clique para voltar ao mapa</span>
            </button>
          </div>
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
      <TableHeader table={table} mayNote={mayNote} sheet={sheet} onLobby={onLobby} />
      {play}
      <NoteComposer table={table} />
    </div>
  )
}

interface SheetButtonProps {
  label: string
  /** They have no character yet and could make one. */
  create: boolean
  open: boolean
  onClick: () => void
}

function TableHeader({
  table,
  mayNote,
  sheet,
  onLobby,
}: {
  table: TableDetail
  mayNote: boolean
  sheet: SheetButtonProps | null
  onLobby: () => void
}) {
  return (
    <header className="border-border flex h-12 shrink-0 items-center gap-3 border-b px-4">
      <h1 className="font-display truncate text-lg font-bold">{table.name}</h1>
      <span className="text-muted hidden truncate text-xs lg:inline">
        {table.systems.map((s) => TABLE_SYSTEMS[s].name).join(' · ')}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Tooltip content="Tela cheia: a mesa ocupa a tela inteira">
          <button
            type="button"
            aria-label="Tela cheia"
            onClick={() => useTableUi.getState().setFullscreen(true)}
            className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg"
          >
            <Maximize className="size-4" />
          </button>
        </Tooltip>
        <Tooltip content="Próxima sessão, presença e personagens, sem sair da chamada">
          <Button size="sm" variant="ghost" onClick={onLobby}>
            <DoorOpen /> Saguão
          </Button>
        </Tooltip>
        {sheet && (
          <Button
            size="sm"
            variant={sheet.create ? 'primary' : sheet.open ? 'secondary' : 'ghost'}
            onClick={sheet.onClick}
          >
            <ScrollText /> {sheet.label}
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
        <MusicButton />
      </div>
    </header>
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
    const end = () => useTableUi.getState().setFullscreen(false)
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
  useEffect(() => () => useTableUi.getState().setFullscreen(false), [])
}

/** The call's buttons under the cameras, in full screen. */
function FullscreenControls({
  table,
  chat,
  sheet,
}: {
  table: TableDetail
  chat: { active: boolean; toggle: () => void }
  sheet: SheetButtonProps | null
}) {
  const media = useMediaToggles()
  const musicOpen = useRoomUi((s) => s.musicOpen)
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
    <div className="bg-surface/90 flex shrink-0 flex-wrap items-center justify-center gap-1.5 rounded-xl p-1.5">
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
      <Tooltip
        content={media.deafened ? 'Desativar ensurdecer' : 'Ensurdecer'}
        shortcut="Ctrl+Shift+D"
      >
        <button
          type="button"
          aria-label={media.deafened ? 'Desativar ensurdecer' : 'Ensurdecer'}
          aria-pressed={media.deafened}
          disabled={media.busy === 'deafen'}
          onClick={() => void media.toggleDeafen()}
          className={button(!media.deafened)}
        >
          {media.deafened ? <HeadphoneOff /> : <Headphones />}
        </button>
      </Tooltip>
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
      {sheet && (
        <Tooltip content={sheet.label}>
          <button
            type="button"
            aria-label={sheet.label}
            aria-pressed={sheet.open}
            onClick={sheet.onClick}
            className={button(sheet.open || sheet.create)}
          >
            <ScrollText />
          </button>
        </Tooltip>
      )}
      <Tooltip content="Música e watch party" shortcut="Ctrl+Shift+P">
        <button
          type="button"
          aria-label="Música e watch party"
          aria-pressed={musicOpen}
          onClick={() => useRoomUi.getState().toggleMusic()}
          className={button(musicOpen)}
        >
          <Music />
        </button>
      </Tooltip>
      <Tooltip content="Sair da tela cheia" shortcut="Esc">
        <button
          type="button"
          aria-label="Sair da tela cheia"
          onClick={() => useTableUi.getState().setFullscreen(false)}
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
