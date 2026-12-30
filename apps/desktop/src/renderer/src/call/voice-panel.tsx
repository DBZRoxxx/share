import { useLocalParticipant } from '@livekit/components-react'
import {
  Camera,
  CameraOff,
  Eye,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  Repeat2,
  Settings,
} from 'lucide-react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usesPushToTalk } from '@/audio/mic-chain'
import { useMic } from '@/audio/mic-state'
import { useMediaToggles } from '@/room/media-toggles'
import { useRoomUi } from '@/room/room-ui'
import { useScreenShareState, type ScreenShareController } from '@/room/screen-share'
import { SoundboardButton } from '@/soundboard/soundboard-button'
import { LatencyIndicator } from './latency'
import { PanelButton } from './panel-button'
import { AccountMenu } from '@/components/account-menu'
import { useAuth } from '@/stores/auth'
import { useCall, type CallStatus, type CallTarget } from '@/stores/call'
import { goToCall } from '@/stores/nav'
import { usePrefs } from '@/stores/prefs'
import { useSettingsUi } from '@/stores/settings-ui'

/**
 * The bottom of a sidebar, like Discord's. While in a call: where the user is
 * and leave, then the camera, the screen and the painel de sons. Always: the
 * user (their account menu), mic, headphones and settings. Out of a call the
 * mic and headphones set how the next call starts.
 */
export function VoicePanel() {
  const target = useCall((s) => s.target)
  const status = useCall((s) => s.status)
  const signedIn = useAuth((s) => s.status === 'ready' && !!s.profile)
  if (!signedIn) return null
  const connected = status.state === 'connected'
  return (
    <div className="border-border bg-surface-2/60 flex flex-col border-t">
      {target && (
        <div className="border-border flex flex-col gap-2 border-b p-2">
          <CallRow target={target} status={status} />
          {status.state === 'connected' && (
            <MediaRow controller={status.controller} portalId={target.portalId} />
          )}
        </div>
      )}
      <div className="flex items-center gap-0.5 p-1.5">
        <AccountMenu variant="panel" />
        {connected ? <ConnectedToggles /> : <SavedToggles />}
        <Tooltip content="Configurações">
          <button
            type="button"
            aria-label="Configurações"
            onClick={() => useSettingsUi.getState().setOpen(true)}
            className="text-muted hover:bg-surface-3 hover:text-fg rounded-lg p-1.5"
          >
            <Settings className="size-4" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}

/** The latency to the server, "Na voz", the channel and where (click to go back to it), and leave. */
function CallRow({ target, status }: { target: CallTarget; status: CallStatus }) {
  const state = status.state
  const leaveLabel = target.channelKind === 'table' ? 'Sair da mesa' : 'Sair da voz'
  return (
    <div className="flex items-center gap-1">
      {status.state === 'connected' && <LatencyIndicator room={status.room} />}
      <button
        type="button"
        onClick={() => goToCall(target)}
        className="min-w-0 flex-1 rounded-lg px-1 text-left"
      >
        <span
          className={cn(
            'block text-xs font-semibold',
            state === 'connected'
              ? 'text-success'
              : state === 'connecting'
                ? 'text-warning'
                : 'text-danger',
          )}
        >
          {state === 'connected'
            ? 'Na voz'
            : state === 'connecting'
              ? 'Conectando ao canal…'
              : 'Fora da voz'}
        </span>
        <span className="text-muted block truncate text-xs">
          {target.name} · {target.place}
        </span>
      </button>
      <Tooltip content={leaveLabel}>
        <button
          type="button"
          aria-label={leaveLabel}
          onClick={() => useCall.getState().leave()}
          className="text-muted hover:bg-danger/20 hover:text-danger rounded-lg p-1.5"
        >
          <PhoneOff className="size-4" />
        </button>
      </Tooltip>
    </div>
  )
}

/** Whether the user may speak and show things (a mesa's Espectadores may not). */
function useMayPublish() {
  const { localParticipant } = useLocalParticipant()
  return localParticipant.permissions?.canPublish !== false
}

function ConnectedToggles() {
  const media = useMediaToggles()
  const mayPublish = useMayPublish()
  const transmitting = useMic((s) => !!s.level?.open)
  return (
    <MicAndHeadphones
      mic={mayPublish ? media.isMicrophoneEnabled : null}
      transmitting={transmitting}
      deafened={media.deafened}
      busy={!!media.busy}
      onMic={() => void media.toggleMic()}
      onDeafen={() => void media.toggleDeafen()}
    />
  )
}

/**
 * Out of a call: the saved state the next call starts with, changed the way
 * the call's buttons would change it (see useMediaToggles).
 */
function SavedToggles() {
  const joinWithMic = usePrefs((s) => s.joinWithMic)
  const deafened = usePrefs((s) => s.deafened)
  const set = usePrefs((s) => s.set)
  return (
    <MicAndHeadphones
      mic={joinWithMic && !deafened}
      deafened={deafened}
      onMic={() => {
        // Like Discord: speaking again means hearing again.
        if (joinWithMic && !deafened) set({ joinWithMic: false })
        else set({ joinWithMic: true, deafened: false })
      }}
      onDeafen={() => {
        if (!deafened) set({ deafened: true, micBeforeDeafen: joinWithMic && !deafened })
        else set({ deafened: false, joinWithMic: usePrefs.getState().micBeforeDeafen })
      }}
    />
  )
}

function MicAndHeadphones({
  mic,
  transmitting,
  deafened,
  busy,
  onMic,
  onDeafen,
}: {
  /** Whether the mic is on, or null when the user can't speak (no button). */
  mic: boolean | null
  transmitting?: boolean
  deafened: boolean
  busy?: boolean
  onMic: () => void
  onDeafen: () => void
}) {
  const pttKey = usePrefs((s) => (usesPushToTalk(s.audio) ? s.audio.pttBinding?.label : null))
  const micLabel = mic
    ? pttKey
      ? `Desligar microfone · segure ${pttKey} para falar`
      : 'Desligar microfone'
    : 'Ligar microfone'
  const deafenLabel = deafened ? 'Desativar ensurdecer' : 'Ensurdecer'
  return (
    <>
      {mic !== null && (
        <Tooltip content={micLabel} shortcut="Ctrl+Shift+M">
          <button
            type="button"
            aria-label={micLabel}
            aria-pressed={!mic}
            disabled={busy}
            onClick={onMic}
            className={cn(
              'rounded-lg p-1.5 disabled:opacity-60',
              !mic
                ? 'bg-danger/20 text-danger'
                : transmitting
                  ? 'text-success hover:bg-surface-3'
                  : 'text-muted hover:bg-surface-3 hover:text-fg',
            )}
          >
            {mic ? <Mic className="size-4" /> : <MicOff className="size-4" />}
          </button>
        </Tooltip>
      )}
      <Tooltip content={deafenLabel} shortcut="Ctrl+Shift+D">
        <button
          type="button"
          aria-label={deafenLabel}
          aria-pressed={deafened}
          disabled={busy}
          onClick={onDeafen}
          className={cn(
            'rounded-lg p-1.5 disabled:opacity-60',
            deafened ? 'bg-danger/20 text-danger' : 'text-muted hover:bg-surface-3 hover:text-fg',
          )}
        >
          {deafened ? <HeadphoneOff className="size-4" /> : <Headphones className="size-4" />}
        </button>
      </Tooltip>
    </>
  )
}

function MediaRow({
  controller,
  portalId,
}: {
  controller: ScreenShareController
  portalId: string | null
}) {
  const media = useMediaToggles()
  const mayPublish = useMayPublish()
  const share = useScreenShareState(controller)
  const setPickerOpen = useRoomUi((s) => s.setPickerOpen)
  const sharing = share.status === 'live'

  if (!mayPublish) {
    return (
      <Tooltip content="Espectadores assistem e escrevem no chat. O Mestre pode te sentar à mesa como Jogador.">
        <span className="bg-surface-3 text-muted flex h-9 items-center justify-center gap-2 rounded-lg text-xs">
          <Eye className="size-4" /> Assistindo
        </span>
      </Tooltip>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {sharing && (
        <div className="bg-accent/10 flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-xs">
          <span className="relative flex size-2 shrink-0">
            <span className="bg-accent absolute inline-flex size-full animate-ping rounded-full opacity-60" />
            <span className="bg-accent relative inline-flex size-2 rounded-full" />
          </span>
          <span className="truncate">
            Compartilhando <strong className="font-medium">{share.sourceName}</strong>
            {share.audio !== 'none' && <span className="text-muted"> · com áudio</span>}
          </span>
        </div>
      )}
      <div className="flex gap-1.5">
        <PanelButton
          label={media.isCameraEnabled ? 'Desligar câmera' : 'Ligar câmera'}
          shortcut="Ctrl+Shift+V"
          active={media.isCameraEnabled}
          busy={media.busy === 'camera'}
          onClick={() => void media.toggleCamera()}
        >
          {media.isCameraEnabled ? <Camera /> : <CameraOff />}
        </PanelButton>
        {sharing ? (
          <>
            <PanelButton
              label="Trocar o que está sendo compartilhado"
              onClick={() => setPickerOpen(true)}
            >
              <Repeat2 />
            </PanelButton>
            <PanelButton
              label="Parar de compartilhar"
              shortcut="Ctrl+Shift+S"
              danger
              onClick={() => void controller.stop()}
            >
              <MonitorOff />
            </PanelButton>
          </>
        ) : (
          <PanelButton
            label="Compartilhar tela"
            shortcut="Ctrl+Shift+S"
            busy={share.status === 'starting'}
            onClick={() => setPickerOpen(true)}
          >
            <MonitorUp />
          </PanelButton>
        )}
        {/* The painel de sons belongs to a Portal: not in Sussurro calls. */}
        {portalId && <SoundboardButton portalId={portalId} />}
      </div>
    </div>
  )
}
