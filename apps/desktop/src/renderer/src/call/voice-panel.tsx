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
} from 'lucide-react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usesPushToTalk } from '@/audio/mic-chain'
import { useMic } from '@/audio/mic-state'
import { useMediaToggles } from '@/room/control-bar'
import { useRoomUi } from '@/room/room-ui'
import { useScreenShareState, type ScreenShareController } from '@/room/screen-share'
import { SoundboardButton } from '@/soundboard/soundboard-button'
import { PanelButton } from './panel-button'
import { useCall } from '@/stores/call'
import { goToCall } from '@/stores/nav'
import { usePrefs } from '@/stores/prefs'

/**
 * The call's controls at the bottom of a sidebar, like Discord's: where the
 * user is, mic, headphones and leave; under it the camera, the screen and the
 * painel de sons. Shown wherever the user is, so the call never needs its own
 * screen open to be handled.
 */
export function VoicePanel() {
  const target = useCall((s) => s.target)
  const status = useCall((s) => s.status)
  if (!target) return null
  const state = status.state
  const leaveLabel = target.channelKind === 'table' ? 'Sair da mesa' : 'Sair da voz'
  return (
    <div className="border-border bg-surface-2/60 flex flex-col gap-2 border-t p-2">
      <div className="flex items-center gap-1">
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
                ? 'Conectando…'
                : 'Fora da voz'}
          </span>
          <span className="text-muted block truncate text-xs">
            {target.name} · {target.place}
          </span>
        </button>
        {state === 'connected' && <ConnectedToggles />}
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
      {state === 'connected' && (
        <MediaRow controller={status.controller} portalId={target.portalId} />
      )}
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
  const pttKey = usePrefs((s) => (usesPushToTalk(s.audio) ? s.audio.pttBinding?.label : null))
  const micLabel = media.isMicrophoneEnabled
    ? pttKey
      ? `Desligar microfone · segure ${pttKey} para falar`
      : 'Desligar microfone'
    : 'Ligar microfone'
  const deafenLabel = media.deafened ? 'Desativar ensurdecer' : 'Ensurdecer'
  return (
    <>
      {mayPublish && (
        <Tooltip content={micLabel} shortcut="Ctrl+Shift+M">
          <button
            type="button"
            aria-label={micLabel}
            aria-pressed={!media.isMicrophoneEnabled}
            disabled={!!media.busy}
            onClick={() => void media.toggleMic()}
            className={cn(
              'rounded-lg p-1.5 disabled:opacity-60',
              !media.isMicrophoneEnabled
                ? 'bg-danger/20 text-danger'
                : transmitting
                  ? 'text-success hover:bg-surface-3'
                  : 'text-muted hover:bg-surface-3 hover:text-fg',
            )}
          >
            {media.isMicrophoneEnabled ? <Mic className="size-4" /> : <MicOff className="size-4" />}
          </button>
        </Tooltip>
      )}
      <Tooltip content={deafenLabel} shortcut="Ctrl+Shift+D">
        <button
          type="button"
          aria-label={deafenLabel}
          aria-pressed={media.deafened}
          disabled={!!media.busy}
          onClick={() => void media.toggleDeafen()}
          className={cn(
            'rounded-lg p-1.5 disabled:opacity-60',
            media.deafened
              ? 'bg-danger/20 text-danger'
              : 'text-muted hover:bg-surface-3 hover:text-fg',
          )}
        >
          {media.deafened ? <HeadphoneOff className="size-4" /> : <Headphones className="size-4" />}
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
