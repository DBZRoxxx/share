import { useLocalParticipant, useParticipants } from '@livekit/components-react'
import { ATTR_DEAFENED } from '@share/shared'
import type { LocalParticipant } from 'livekit-client'
import {
  Camera,
  Eye,
  CameraOff,
  HeadphoneOff,
  Headphones,
  LayoutGrid,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  Music,
  PhoneOff,
  RectangleHorizontal,
  Repeat2,
  Settings,
  Users,
} from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { describeMediaError } from '@/lib/devices'
import { CAMERA_CAPTURE, cameraPublishOptions, setMicEnabled } from '@/lib/media'
import { cn } from '@/lib/utils'
import { usesPushToTalk } from '@/audio/mic-chain'
import { useMic } from '@/audio/mic-state'
import { useMusic } from '@/music/music-store'
import { SoundboardButton } from '@/soundboard/soundboard-button'
import { useCall } from '@/stores/call'
import { usePrefs } from '@/stores/prefs'
import { useChat } from './chat-store'
import { useRoomUi } from './room-ui'
import { useSettingsUi } from '@/stores/settings-ui'
import { useScreenShareState, type ScreenShareController } from './screen-share'

/** A round button of the bar. Extra props reach the <button> (it can be a popover's trigger). */
export function ControlButton({
  label,
  shortcut,
  active,
  danger,
  busy,
  live,
  children,
  badge,
  ...rest
}: Omit<ComponentProps<'button'>, 'children'> & {
  label: string
  shortcut?: string
  active?: boolean
  danger?: boolean
  busy?: boolean
  /** Ring around the button: the mic is transmitting right now. */
  live?: boolean
  children: ReactNode
  badge?: ReactNode
}) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        {...rest}
        disabled={busy}
        className={cn(
          'relative flex size-12 items-center justify-center rounded-2xl transition-colors disabled:opacity-60 [&_svg]:size-5',
          danger
            ? 'bg-danger/15 text-danger hover:bg-danger/25'
            : active
              ? 'bg-accent hover:bg-accent-hover text-accent-fg'
              : 'bg-surface-2 text-fg hover:bg-surface-3',
          live && 'ring-success ring-offset-surface ring-2 ring-offset-2',
        )}
      >
        {busy ? <Loader2 className="animate-spin" /> : children}
        {badge}
      </button>
    </Tooltip>
  )
}

function Badge({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={cn(
        'absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold',
        accent ? 'bg-accent ring-surface text-accent-fg ring-2' : 'bg-fg text-bg',
      )}
    >
      {children}
    </span>
  )
}

/** Tells the others in the call whether this person is deafened (best effort). */
export function announceDeafened(participant: LocalParticipant, deafened: boolean) {
  participant
    .setAttributes({ [ATTR_DEAFENED]: deafened ? '1' : '' })
    .catch((error: unknown) => console.warn('[call] could not announce deafen', error))
}

export function useMediaToggles() {
  const { localParticipant, isCameraEnabled, isMicrophoneEnabled } = useLocalParticipant()
  const { cameraId, videoCodec } = usePrefs()
  const deafened = usePrefs((s) => s.deafened)
  const [busy, setBusy] = useState<'camera' | 'mic' | 'deafen' | null>(null)
  // A mesa's Espectadores have no mic: deafening must not forget the saved one.
  const mayPublish = localParticipant.permissions?.canPublish !== false

  const setDeafened = (next: boolean) => {
    usePrefs.getState().set({ deafened: next })
    announceDeafened(localParticipant, next)
  }

  const toggleCamera = async () => {
    if (busy) return
    setBusy('camera')
    try {
      await localParticipant.setCameraEnabled(
        !isCameraEnabled,
        { ...CAMERA_CAPTURE, deviceId: cameraId ?? undefined },
        cameraPublishOptions(videoCodec),
      )
    } catch (error) {
      toast.error(describeMediaError(error, 'câmera'))
    } finally {
      setBusy(null)
    }
  }

  const toggleMic = async () => {
    if (busy) return
    setBusy('mic')
    const enable = !isMicrophoneEnabled
    try {
      await setMicEnabled(localParticipant, enable)
      // Saved: the next call (and the next time the app opens) starts this way.
      usePrefs.getState().set({ joinWithMic: enable })
      // Like Discord: speaking again means hearing again.
      if (enable && usePrefs.getState().deafened) setDeafened(false)
    } catch (error) {
      toast.error(describeMediaError(error, 'microfone'))
    } finally {
      setBusy(null)
    }
  }

  /**
   * The headphone button: deafening stops every sound of the call and turns
   * the mic off; undeafening turns the mic back on only if it was on before.
   */
  const toggleDeafen = async () => {
    if (busy) return
    setBusy('deafen')
    try {
      const prefs = usePrefs.getState()
      if (!prefs.deafened) {
        prefs.set({ micBeforeDeafen: mayPublish ? isMicrophoneEnabled : prefs.joinWithMic })
        setDeafened(true)
        if (isMicrophoneEnabled) await setMicEnabled(localParticipant, false)
      } else {
        setDeafened(false)
        if (mayPublish) {
          prefs.set({ joinWithMic: prefs.micBeforeDeafen })
          if (prefs.micBeforeDeafen && !isMicrophoneEnabled) {
            await setMicEnabled(localParticipant, true)
          }
        }
      }
    } catch (error) {
      toast.error(describeMediaError(error, 'microfone'))
    } finally {
      setBusy(null)
    }
  }

  return {
    isCameraEnabled,
    isMicrophoneEnabled,
    deafened,
    toggleCamera,
    toggleMic,
    toggleDeafen,
    busy,
  }
}

/** The headphone button: hear nobody (and mute the mic), like Discord. */
function DeafenButton({ media }: { media: ReturnType<typeof useMediaToggles> }) {
  return (
    <ControlButton
      label={media.deafened ? 'Desativar ensurdecer' : 'Ensurdecer'}
      shortcut="Ctrl+Shift+D"
      active={!media.deafened}
      busy={media.busy === 'deafen'}
      onClick={() => void media.toggleDeafen()}
    >
      {media.deafened ? <HeadphoneOff /> : <Headphones />}
    </ControlButton>
  )
}

export function ControlBar({
  controller,
  onLeave,
  watchOnly,
  hideLayout,
  leaveLabel = 'Sair da voz',
  chat,
}: {
  /** The view's own chat (the mesa's): what the Chat button shows and does. */
  chat?: { active: boolean; toggle: () => void }
  controller: ScreenShareController
  onLeave: () => void
  /** Can't publish (a mesa's Espectador): why, shown instead of mic, camera and screen. */
  watchOnly?: string
  /** The view has its own layout (the mesa). */
  hideLayout?: boolean
  leaveLabel?: string
}) {
  const media = useMediaToggles()
  const share = useScreenShareState(controller)
  const participants = useParticipants()
  const layout = useRoomUi((s) => s.layout)
  const setLayout = useRoomUi((s) => s.setLayout)
  const panel = useRoomUi((s) => s.panel)
  const togglePanel = useRoomUi((s) => s.togglePanel)
  const unread = useChat((s) => s.unread)
  const musicPlaying = useMusic((s) => !!s.room?.playing)
  const setPickerOpen = useRoomUi((s) => s.setPickerOpen)
  const setSettingsOpen = useSettingsUi((s) => s.setOpen)
  const transmitting = useMic((s) => !!s.level?.open)
  const pttKey = usePrefs((s) => (usesPushToTalk(s.audio) ? s.audio.pttBinding?.label : null))
  // The painel de sons belongs to a Portal: not in Sussurro calls.
  const portalId = useCall((s) => s.target?.portalId ?? null)

  const sharing = share.status === 'live'

  return (
    <footer className="border-border bg-surface flex h-20 shrink-0 items-center justify-between gap-4 border-t px-4">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {sharing && (
          <div className="bg-accent/10 flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-sm">
            <span className="relative flex size-2.5 shrink-0">
              <span className="bg-accent absolute inline-flex size-full animate-ping rounded-full opacity-60" />
              <span className="bg-accent relative inline-flex size-2.5 rounded-full" />
            </span>
            <span className="truncate">
              Compartilhando <strong className="font-medium">{share.sourceName}</strong>
              {share.audio !== 'none' && <span className="text-muted"> · com áudio</span>}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        {watchOnly ? (
          <>
            <Tooltip content={watchOnly}>
              <span className="bg-surface-2 text-muted flex h-12 items-center gap-2 rounded-2xl px-4 text-sm">
                <Eye className="size-4" /> Assistindo
              </span>
            </Tooltip>
            <DeafenButton media={media} />
          </>
        ) : (
          <>
            <ControlButton
              label={
                media.isMicrophoneEnabled
                  ? pttKey
                    ? `Desligar microfone · segure ${pttKey} para falar`
                    : 'Desligar microfone'
                  : 'Ligar microfone'
              }
              shortcut="Ctrl+Shift+M"
              active={media.isMicrophoneEnabled}
              live={media.isMicrophoneEnabled && transmitting}
              busy={media.busy === 'mic'}
              onClick={() => void media.toggleMic()}
            >
              {media.isMicrophoneEnabled ? <Mic /> : <MicOff />}
            </ControlButton>
            <DeafenButton media={media} />
            <ControlButton
              label={media.isCameraEnabled ? 'Desligar câmera' : 'Ligar câmera'}
              shortcut="Ctrl+Shift+V"
              active={media.isCameraEnabled}
              busy={media.busy === 'camera'}
              onClick={() => void media.toggleCamera()}
            >
              {media.isCameraEnabled ? <Camera /> : <CameraOff />}
            </ControlButton>

            {sharing ? (
              <>
                <ControlButton
                  label="Trocar o que está sendo compartilhado"
                  onClick={() => setPickerOpen(true)}
                >
                  <Repeat2 />
                </ControlButton>
                <Tooltip content="Parar de compartilhar" shortcut="Ctrl+Shift+S">
                  <Button
                    variant="danger"
                    className="h-12 rounded-2xl px-5"
                    onClick={() => void controller.stop()}
                  >
                    <MonitorOff className="size-5" /> Parar
                  </Button>
                </Tooltip>
              </>
            ) : (
              <Tooltip content="Compartilhar tela" shortcut="Ctrl+Shift+S">
                <Button
                  variant="primary"
                  className="h-12 rounded-2xl px-5"
                  disabled={share.status === 'starting'}
                  onClick={() => setPickerOpen(true)}
                >
                  {share.status === 'starting' ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <MonitorUp className="size-5" />
                  )}
                  Compartilhar tela
                </Button>
              </Tooltip>
            )}
          </>
        )}

        {!hideLayout && (
          <ControlButton
            label={layout === 'grid' ? 'Modo destaque' : 'Modo grade'}
            shortcut="Ctrl+Shift+L"
            onClick={() => setLayout(layout === 'grid' ? 'spotlight' : 'grid')}
          >
            {layout === 'grid' ? <RectangleHorizontal /> : <LayoutGrid />}
          </ControlButton>
        )}

        {portalId && !watchOnly && <SoundboardButton portalId={portalId} />}

        <div className="bg-border mx-1 h-8 w-px" />

        <ControlButton label={leaveLabel} danger onClick={onLeave}>
          <PhoneOff />
        </ControlButton>
      </div>

      <div className="flex flex-1 items-center justify-end gap-2">
        <ControlButton
          label="Chat"
          shortcut="Ctrl+Shift+C"
          active={chat ? chat.active : panel === 'chat'}
          onClick={() => (chat ? chat.toggle() : togglePanel('chat'))}
          badge={
            !chat && unread > 0 && panel !== 'chat' ? (
              <Badge accent>{unread > 99 ? '99+' : unread}</Badge>
            ) : undefined
          }
        >
          <MessageCircle />
        </ControlButton>
        <ControlButton
          label="Música e watch party"
          shortcut="Ctrl+Shift+P"
          active={panel === 'music'}
          onClick={() => togglePanel('music')}
          badge={
            musicPlaying ? (
              <span
                className="bg-accent ring-surface absolute -top-0.5 -right-0.5 size-3 rounded-full ring-2"
                aria-label="Tocando"
              />
            ) : undefined
          }
        >
          <Music />
        </ControlButton>
        <ControlButton
          label="Pessoas na voz"
          active={panel === 'people'}
          onClick={() => togglePanel('people')}
          badge={<Badge>{participants.length}</Badge>}
        >
          <Users />
        </ControlButton>
        <ControlButton label="Configurações" onClick={() => setSettingsOpen(true)}>
          <Settings />
        </ControlButton>
      </div>
    </footer>
  )
}
