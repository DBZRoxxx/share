import { has, P } from '@share/shared/permissions'
import {
  STREAM_PREVIEW_EVERY_MS,
  type PortalChannel,
  type PortalSummary,
} from '@share/shared/portal'
import { Dices, Loader2, Volume2 } from 'lucide-react'
import { RoomEvent, Track, type Room, type VideoTrack } from 'livekit-client'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { Slot } from 'radix-ui'
import { MutualPortals, openUserCard, ProfileSummary } from '@/components/user-card'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/primitives'
import { AccountError } from '@/lib/account-api'
import { portalApi } from '@/lib/portal-api'
import { openChannelRow } from '@/portal/join-channel'
import { findVoicePresence } from '@/portal/voice-presence'
import { useRoomUi } from '@/room/room-ui'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { useFriends } from '@/stores/friends'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** A card seen this recently is shown as is, without asking the server again. */
const FRESH_MS = 30_000
/** After a card failed to load (gone, or no connection), hovering waits this long to try again. */
const RETRY_MS = 60_000

const loadedAt = new Map<string, number>()
const failedAt = new Map<string, number>()

/**
 * Hovering someone's photo or name shows their profile, like Discord: banner,
 * status, bio, Portais in common, the voice channel they are in (among those
 * the user sees) and, when they share their screen there, a preview of it.
 * The child must accept a ref and props (asChild); so does this, to sit inside
 * another asChild trigger. Clicking keeps doing what it did (usually the full
 * profile).
 */
export function UserHoverCard({
  userId,
  children,
  side = 'right',
  align = 'start',
  ...triggerProps
}: {
  userId: string
  children: ReactNode
  side?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
} & Omit<ComponentProps<typeof HoverCardTrigger>, 'children' | 'asChild'>) {
  const me = useAuth((s) => s.profile?.id)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  // The user themself, and people from rooms without accounts: no card. Props
  // (and the ref) from an outer asChild trigger, like a context menu, go on.
  if (userId === me || !UUID.test(userId)) {
    return <Slot.Root {...(triggerProps as Record<string, unknown>)}>{children}</Slot.Root>
  }
  return (
    <HoverCard
      open={open}
      onOpenChange={(o) => setOpen(o && Date.now() - (failedAt.get(userId) ?? 0) > RETRY_MS)}
      openDelay={450}
      closeDelay={150}
    >
      <HoverCardTrigger asChild {...triggerProps}>
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        side={side}
        align={align}
        className="flex max-h-[min(560px,calc(100vh-2rem))] w-[300px] flex-col overflow-x-hidden overflow-y-auto"
      >
        <HoverBody userId={userId} onClose={close} />
      </HoverCardContent>
    </HoverCard>
  )
}

function HoverBody({ userId, onClose }: { userId: string; onClose: () => void }) {
  const card = useFriends((s) => s.cards[userId] ?? null)

  useEffect(() => {
    const cached = !!useFriends.getState().cards[userId]
    if (cached && Date.now() - (loadedAt.get(userId) ?? 0) < FRESH_MS) return
    let cancelled = false
    void useFriends
      .getState()
      .loadCard(userId)
      .then((fresh) => {
        if (fresh) {
          loadedAt.set(userId, Date.now())
          return
        }
        failedAt.set(userId, Date.now())
        if (!cancelled && !cached) onClose()
      })
    return () => {
      cancelled = true
    }
  }, [userId, onClose])

  return (
    <ProfileSummary userId={userId} card={card} compact>
      {card && (
        <>
          <VoiceActivity userId={userId} onClose={onClose} />
          <MutualPortals card={card} onOpen={onClose} />
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => {
              onClose()
              openUserCard(userId)
            }}
          >
            Ver perfil completo
          </Button>
        </>
      )}
    </ProfileSummary>
  )
}

/** The voice channel (or mesa) they are in, when the user sees it; their screen, if shared. */
function VoiceActivity({ userId, onClose }: { userId: string; onClose: () => void }) {
  const voice = usePortals((s) => s.voice)
  const portals = usePortals((s) => s.portals)
  const presence = useMemo(
    () => findVoicePresence(voice, portals, userId),
    [voice, portals, userId],
  )
  if (!presence) return null
  const { portal, channel, participant } = presence
  const Icon = channel.kind === 'table' ? Dices : Volume2

  return (
    <div className="bg-surface-2 flex flex-col gap-2 rounded-xl p-3">
      <p className="text-muted text-xs font-semibold tracking-widest uppercase">
        {participant.screen ? 'Transmitindo' : channel.kind === 'table' ? 'Na mesa' : 'Na voz'}
      </p>
      <button
        type="button"
        onClick={() => {
          onClose()
          useNav.getState().openPortal(portal.id, channel.id)
        }}
        className="flex min-w-0 items-center gap-1.5 text-left text-sm hover:underline"
      >
        <Icon className="text-success size-4 shrink-0" />
        <span className="truncate font-medium">{channel.name}</span>
        <span className="text-muted shrink-0">·</span>
        <span className="text-muted truncate">{portal.name}</span>
      </button>
      {participant.screen && (
        <StreamPreview portal={portal} channel={channel} userId={userId} onClose={onClose} />
      )}
    </div>
  )
}

/**
 * Their screen: live when the user is in the same call, otherwise the last
 * frame their app sent (refreshed while the card is open). Clicking watches it.
 */
function StreamPreview({
  portal,
  channel,
  userId,
  onClose,
}: {
  portal: PortalSummary
  channel: PortalChannel
  userId: string
  onClose: () => void
}) {
  const room = useCall((s) =>
    s.target?.channelId === channel.id && s.status.state === 'connected' ? s.status.room : null,
  )
  const live = useScreenTrack(room, userId)
  const thumbnail = useThumbnail(channel.id, userId, !live)
  const canWatch = !!room || has(channel.permissions, P.CONNECT)

  const watch = () => {
    onClose()
    if (!room) {
      openChannelRow(portal, channel)
      return
    }
    useNav.getState().openPortal(portal.id, channel.id)
    useRoomUi.setState({
      layout: 'spotlight',
      spotlightKey: `${userId}:${Track.Source.ScreenShare}`,
    })
  }

  return (
    <button
      type="button"
      onClick={watch}
      disabled={!canWatch}
      aria-label={room ? 'Ver a transmissão' : 'Entrar e assistir à transmissão'}
      className="group relative aspect-video w-full overflow-hidden rounded-lg bg-black disabled:cursor-default"
    >
      {live ? (
        <LiveVideo track={live} />
      ) : thumbnail.image ? (
        <img src={thumbnail.image} alt="" className="size-full object-contain" />
      ) : (
        <span className="text-muted absolute inset-0 flex items-center justify-center text-xs">
          {thumbnail.loading ? <Loader2 className="size-5 animate-spin" /> : 'Sem prévia ainda'}
        </span>
      )}
      <span className="bg-danger absolute top-1.5 left-1.5 rounded px-1 text-[9px] leading-4 font-bold tracking-wider text-white">
        AO VIVO
      </span>
      {canWatch && (
        <span className="absolute inset-0 hidden items-center justify-center bg-black/55 text-sm font-semibold text-white group-hover:flex">
          {room ? 'Ver transmissão' : 'Entrar e assistir'}
        </span>
      )}
    </button>
  )
}

/** Their screen share in the user's own call, once subscribed. */
function useScreenTrack(room: Room | null, userId: string): VideoTrack | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!room) return () => undefined
      const events = [
        RoomEvent.TrackSubscribed,
        RoomEvent.TrackUnsubscribed,
        RoomEvent.TrackMuted,
        RoomEvent.TrackUnmuted,
        RoomEvent.ParticipantDisconnected,
      ] as const
      for (const e of events) room.on(e, onChange)
      return () => {
        for (const e of events) room.off(e, onChange)
      }
    },
    [room],
  )
  const read = () => {
    const pub = room?.remoteParticipants.get(userId)?.getTrackPublication(Track.Source.ScreenShare)
    return pub?.isSubscribed && !pub.isMuted ? (pub.videoTrack ?? null) : null
  }
  return useSyncExternalStore(subscribe, read)
}

function LiveVideo({ track }: { track: VideoTrack }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track])
  return <video ref={ref} muted playsInline autoPlay className="size-full object-contain" />
}

/** Last frames seen, so opening the card again shows one right away. */
const thumbnails = new Map<string, string>()

function useThumbnail(channelId: string, userId: string, enabled: boolean) {
  const key = `${channelId}:${userId}`
  const [image, setImage] = useState<string | null>(() => thumbnails.get(key) ?? null)
  const [tried, setTried] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    const load = () =>
      portalApi
        .streamPreview(channelId, userId)
        .then(
          (preview) => {
            thumbnails.set(key, preview.image)
            if (!stopped) setImage(preview.image)
          },
          (error: unknown) => {
            // No frame yet (just started): an old one would show something else.
            if (error instanceof AccountError && error.status === 404) {
              thumbnails.delete(key)
              if (!stopped) setImage(null)
            }
          },
        )
        .finally(() => !stopped && setTried(true))
    void load()
    const timer = setInterval(() => void load(), STREAM_PREVIEW_EVERY_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [channelId, userId, key, enabled])

  return { image, loading: !image && !tried }
}
