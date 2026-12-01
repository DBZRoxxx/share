import { useLocalParticipant } from '@livekit/components-react'
import { ATTR_DEAFENED } from '@share/shared'
import type { LocalParticipant } from 'livekit-client'
import {
  LayoutGrid,
  Loader2,
  MessageCircle,
  Music,
  RectangleHorizontal,
  Settings,
} from 'lucide-react'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Tooltip } from '@/components/ui/primitives'
import { describeMediaError } from '@/lib/devices'
import { CAMERA_CAPTURE, cameraPublishOptions, setMicEnabled } from '@/lib/media'
import { cn } from '@/lib/utils'
import { useMusic } from '@/music/music-store'
import { usePrefs } from '@/stores/prefs'
import { useChat } from './chat-store'
import { useRoomUi } from './room-ui'
import { useSettingsUi } from '@/stores/settings-ui'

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

/**
 * The bar under the call: how it is laid out and the side panels. Mic,
 * headphones, camera, screen, sounds and leave are in the sidebar's voice
 * panel (VoicePanel), like Discord.
 */
export function ControlBar({
  hideLayout,
  chat,
}: {
  /** The view's own chat (the mesa's): what the Chat button shows and does. */
  chat?: { active: boolean; toggle: () => void }
  /** The view has its own layout (the mesa). */
  hideLayout?: boolean
}) {
  const layout = useRoomUi((s) => s.layout)
  const setLayout = useRoomUi((s) => s.setLayout)
  const panel = useRoomUi((s) => s.panel)
  const togglePanel = useRoomUi((s) => s.togglePanel)
  const unread = useChat((s) => s.unread)
  const musicPlaying = useMusic((s) => !!s.room?.playing)
  const setSettingsOpen = useSettingsUi((s) => s.setOpen)

  return (
    <footer className="border-border bg-surface flex h-16 shrink-0 items-center justify-center gap-2 border-t px-4">
      {!hideLayout && (
        <ControlButton
          label={layout === 'grid' ? 'Modo destaque' : 'Modo grade'}
          shortcut="Ctrl+Shift+L"
          onClick={() => setLayout(layout === 'grid' ? 'spotlight' : 'grid')}
        >
          {layout === 'grid' ? <RectangleHorizontal /> : <LayoutGrid />}
        </ControlButton>
      )}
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
      <ControlButton label="Configurações" onClick={() => setSettingsOpen(true)}>
        <Settings />
      </ControlButton>
    </footer>
  )
}
