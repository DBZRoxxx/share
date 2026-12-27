import { isTrackReference, type TrackReferenceOrPlaceholder } from '@livekit/components-react'
import { ATTR_DEAFENED } from '@share/shared'
import { ParticipantEvent, Track, type Participant, type VideoTrack } from 'livekit-client'
import {
  AudioLines,
  Expand,
  HeadphoneOff,
  MicOff,
  MonitorUp,
  PictureInPicture2,
  Pin,
  PinOff,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useSpeaking } from '@/call/speaking'
import { Slider, Tooltip } from '@/components/ui/primitives'
import { cn, hueFor, initials } from '@/lib/utils'
import { useSoundFx } from '@/soundboard/sound-store'
import { useAvatarUrl } from '@/stores/avatars'
import { peerGain, toggleMutePatch } from '@/stores/peer-audio'
import { usePrefs } from '@/stores/prefs'
import { useCall } from '@/stores/call'
import { ParticipantMenu } from './participant-menu'
import { PopoutWindow } from './popout'
import { tileKey, useRoomUi } from './room-ui'
import { stopTileClick, useTileClick } from './tile-click'
import { formatStats, useVideoStats } from './use-video-stats'
import { ForeignVideoView, VideoView } from './video-view'

export function displayName(p: Participant): string {
  return p.name || p.identity.slice(0, 8)
}

const MIC_EVENTS = [
  ParticipantEvent.TrackMuted,
  ParticipantEvent.TrackUnmuted,
  ParticipantEvent.TrackPublished,
  ParticipantEvent.TrackUnpublished,
  ParticipantEvent.LocalTrackPublished,
  ParticipantEvent.LocalTrackUnpublished,
] as const

/**
 * True when the participant's microphone is off: never turned on (no track)
 * or muted. Re-renders on every change, for everyone in the room.
 */
export function useMicMuted(participant: Participant): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      for (const e of MIC_EVENTS) participant.on(e, onChange)
      return () => {
        for (const e of MIC_EVENTS) participant.off(e, onChange)
      }
    },
    [participant],
  )
  return useSyncExternalStore(subscribe, () => {
    const pub = participant.getTrackPublication(Track.Source.Microphone)
    return !pub || pub.isMuted
  })
}

/** True while the participant is deafened (hears nobody). Re-renders on every change. */
export function useDeafened(participant: Participant): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      participant.on(ParticipantEvent.AttributesChanged, onChange)
      return () => {
        participant.off(ParticipantEvent.AttributesChanged, onChange)
      }
    },
    [participant],
  )
  return useSyncExternalStore(subscribe, () => participant.attributes[ATTR_DEAFENED] === '1')
}

export function Avatar({
  participant,
  size = 'md',
  speaking,
}: {
  participant: Participant
  size?: '2xs' | 'xs' | 'sm' | 'md' | 'lg'
  speaking?: boolean
}) {
  const muted = useMicMuted(participant)
  const deafened = useDeafened(participant)
  return (
    <NameAvatar
      seed={participant.identity}
      name={displayName(participant)}
      size={size}
      speaking={speaking && !muted}
      muted={muted}
      deafened={deafened}
    />
  )
}

const BADGE_SIZES = {
  '2xs': 'size-3 [&_svg]:size-1.5',
  xs: 'size-3.5 [&_svg]:size-2',
  sm: 'size-4 [&_svg]:size-2.5',
  md: 'size-6 [&_svg]:size-3.5',
  lg: 'size-8 [&_svg]:size-4.5',
}

/** Avatar from a name alone (e.g. chat authors who already left the room). */
export function NameAvatar({
  seed,
  name,
  size = 'md',
  speaking,
  muted,
  deafened,
  src,
}: {
  seed: string
  name: string
  size?: '2xs' | 'xs' | 'sm' | 'md' | 'lg'
  speaking?: boolean
  /** Shows a "microphone off" badge. */
  muted?: boolean
  /** Shows a "deafened" badge (wins over `muted`). */
  deafened?: boolean
  /** Profile photo; by default the one known for `seed` (see stores/avatars). */
  src?: string | null
}) {
  const hue = hueFor(seed)
  const stored = useAvatarUrl(seed)
  const photo = src === undefined ? stored : src
  const [broken, setBroken] = useState<string | null>(null)
  const sizes = {
    '2xs': 'size-5 text-[9px]',
    xs: 'size-7 text-[11px]',
    sm: 'size-8 text-xs',
    md: 'size-16 text-xl',
    lg: 'size-24 text-3xl',
  }
  return (
    <span className="relative inline-flex shrink-0">
      <span
        className={cn(
          'ring-offset-surface flex shrink-0 items-center justify-center rounded-full font-semibold text-white ring-offset-2 transition-shadow',
          sizes[size],
          speaking && 'ring-success ring-2',
        )}
        style={{
          background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 40) % 360} 65% 45%))`,
        }}
        aria-hidden="true"
      >
        {photo && broken !== photo ? (
          <img
            src={photo}
            alt=""
            draggable={false}
            referrerPolicy="no-referrer"
            className="size-full rounded-full object-cover"
            onError={() => setBroken(photo)}
          />
        ) : (
          initials(name)
        )}
      </span>
      {(muted || deafened) && (
        <span
          className={cn(
            'bg-danger border-surface-2 absolute -right-0.5 -bottom-0.5 flex items-center justify-center rounded-full border-2 text-white',
            BADGE_SIZES[size],
          )}
          role="img"
          aria-label={deafened ? 'Ensurdecido' : 'Microfone desligado'}
          title={deafened ? 'Ensurdecido' : 'Microfone desligado'}
        >
          {deafened ? <HeadphoneOff /> : <MicOff />}
        </span>
      )}
    </span>
  )
}

function TileButton({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Tooltip content={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        className="flex size-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur transition-colors hover:bg-black/80 [&_svg]:size-4"
      >
        {children}
      </button>
    </Tooltip>
  )
}

/** The sound this person just played from the painel de sons, for a moment. */
function SoundFxBadge({ identity }: { identity: string }) {
  const fx = useSoundFx((s) => s.byIdentity[identity])
  if (!fx) return null
  return (
    <div
      key={fx.at}
      className="animate-scale-in pointer-events-none absolute top-2 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-xs font-medium text-white backdrop-blur"
      role="status"
    >
      {fx.emoji ? (
        <span className="text-base leading-none">{fx.emoji}</span>
      ) : (
        <AudioLines className="size-3.5 shrink-0" />
      )}
      <span className="truncate">{fx.name}</span>
    </div>
  )
}

export function MediaTile({
  trackRef,
  variant,
  hasScreenAudio = false,
  clickToSpotlight = true,
  fit,
  style,
}: {
  trackRef: TrackReferenceOrPlaceholder
  variant: 'main' | 'strip'
  hasScreenAudio?: boolean
  /** How the video fills the tile; by default screens and main tiles show whole, strips crop. */
  fit?: 'contain' | 'cover'
  /**
   * Whether a click puts the tile in the stage's spotlight (or takes it out).
   * Off at a mesa, whose seats have their own spotlight. Double-click is
   * always full screen.
   */
  clickToSpotlight?: boolean
  style?: CSSProperties
}) {
  const { participant, source } = trackRef
  const key = tileKey(participant, source)
  const isScreen = source === Track.Source.ScreenShare
  const isLocal = participant.isLocal

  const tileRef = useRef<HTMLDivElement>(null)
  const speaking = useSpeaking(participant.identity)
  const micMuted = useMicMuted(participant)
  const deafened = useDeafened(participant)
  const showStats = usePrefs((s) => s.showStats)

  const layout = useRoomUi((s) => s.layout)
  const spotlightKey = useRoomUi((s) => s.spotlightKey)
  const toggleSpotlight = useRoomUi((s) => s.toggleSpotlight)
  const poppedOut = useRoomUi((s) => !!s.poppedOut[key])
  const setPoppedOut = useRoomUi((s) => s.setPoppedOut)
  // Kept per person: their next screen share starts at this volume.
  const screenAudio = usePrefs((s) => s.screenAudio[participant.identity])
  const volume = peerGain(screenAudio)
  const setScreenAudio = usePrefs((s) => s.setScreenAudio)
  const [hovered, setHovered] = useState(false)

  const pub = isTrackReference(trackRef) ? trackRef.publication : undefined
  const track = pub?.track as VideoTrack | undefined
  const hasVideo = !!track && !pub?.isMuted
  const isSpotlit = layout === 'spotlight' && spotlightKey === key
  const stats = useVideoStats(track, showStats && hasVideo && !poppedOut)

  const name = displayName(participant)
  const callPortalId = useCall((s) => s.target?.portalId)
  const callChannelId = useCall((s) => s.target?.channelId)
  const label = isScreen
    ? isLocal
      ? 'Sua tela'
      : `Tela de ${name}`
    : isLocal
      ? `${name} (você)`
      : name
  const mirror = isLocal && source === Track.Source.Camera

  const fullscreen = () => {
    const el = tileRef.current
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void el.requestFullscreen()
  }

  const clicks = useTileClick(() => {
    if (clickToSpotlight) toggleSpotlight(key)
  }, fullscreen)

  const tile = (
    <div
      ref={tileRef}
      style={style}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      {...clicks}
      title={
        clickToSpotlight
          ? isSpotlit
            ? 'Clique para voltar à grade'
            : 'Clique para destacar · clique duas vezes para tela cheia'
          : undefined
      }
      className={cn(
        'group bg-surface-2 relative isolate overflow-hidden rounded-xl select-none',
        clickToSpotlight && 'cursor-pointer',
        variant === 'strip' && 'aspect-video h-full shrink-0',
        speaking && !isScreen && 'ring-success ring-2',
        isSpotlit && variant === 'strip' && 'ring-accent ring-2',
      )}
    >
      {poppedOut ? (
        <div className="bg-surface-2 text-muted flex size-full flex-col items-center justify-center gap-2 text-center text-sm">
          <PictureInPicture2 className="size-6" />
          {variant === 'main' && <span>Aberta em outra janela</span>}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setPoppedOut(key, false)
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="bg-surface-3 text-fg hover:bg-border flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"
          >
            <Undo2 className="size-3.5" /> Trazer de volta
          </button>
        </div>
      ) : hasVideo && track ? (
        <VideoView
          track={track}
          fit={fit ?? (isScreen || variant === 'main' ? 'contain' : 'cover')}
          mirror={mirror}
        />
      ) : (
        <div className="flex size-full items-center justify-center">
          <Avatar
            participant={participant}
            size={variant === 'main' ? 'lg' : 'md'}
            speaking={speaking}
          />
        </div>
      )}

      {/* Name label */}
      <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium text-white backdrop-blur">
        {isScreen && <MonitorUp className="size-3.5 shrink-0" />}
        {!isScreen &&
          (deafened ? (
            <HeadphoneOff className="text-danger size-3.5 shrink-0" aria-label="Ensurdecido" />
          ) : (
            micMuted && (
              <MicOff className="text-danger size-3.5 shrink-0" aria-label="Microfone desligado" />
            )
          ))}
        <span className="truncate">{label}</span>
      </div>

      {!isScreen && <SoundFxBadge identity={participant.identity} />}

      {/* Stats */}
      {stats && (
        <div className="pointer-events-none absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white/90">
          {formatStats(stats)}
        </div>
      )}

      {/* Hover actions */}
      <div
        className={cn(
          'absolute top-2 right-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100',
          hovered && 'opacity-100',
        )}
      >
        {isScreen && hasScreenAudio && !isLocal && (
          <div
            className="flex items-center gap-2 rounded-lg bg-black/55 pr-3 backdrop-blur"
            {...stopTileClick}
          >
            <TileButton
              label={volume > 0 ? 'Silenciar' : 'Ativar som'}
              onClick={() => setScreenAudio(participant.identity, toggleMutePatch(screenAudio))}
            >
              {volume > 0 ? <Volume2 /> : <VolumeX />}
            </TileButton>
            <Slider
              className="w-20"
              min={0}
              max={1}
              step={0.01}
              value={[volume]}
              onValueChange={([v]) =>
                setScreenAudio(participant.identity, { volume: v ?? 0, muted: false })
              }
            />
          </div>
        )}
        {clickToSpotlight && (
          <TileButton
            label={isSpotlit ? 'Sair do destaque' : 'Destacar'}
            onClick={() => toggleSpotlight(key)}
          >
            {isSpotlit ? <PinOff /> : <Pin />}
          </TileButton>
        )}
        {hasVideo && !poppedOut && (
          <TileButton label="Abrir em outra janela" onClick={() => setPoppedOut(key, true)}>
            <PictureInPicture2 />
          </TileButton>
        )}
        {variant === 'main' && hasVideo && !poppedOut && (
          <TileButton label="Tela cheia" onClick={fullscreen}>
            <Expand />
          </TileButton>
        )}
      </div>

      {poppedOut && track && (
        <PopoutWindow
          id={key}
          title={`${label} — Tavernly`}
          onClose={() => setPoppedOut(key, false)}
        >
          <PopoutContent track={track} label={label} mirror={mirror} />
        </PopoutWindow>
      )}
    </div>
  )
  // Right-click on a person's camera or avatar: their volume and mute.
  return isScreen ? (
    tile
  ) : (
    <ParticipantMenu
      identity={participant.identity}
      name={name}
      self={participant.isLocal}
      place={
        callPortalId && callChannelId ? { portalId: callPortalId, channelId: callChannelId } : null
      }
    >
      {tile}
    </ParticipantMenu>
  )
}

function PopoutContent({
  track,
  label,
  mirror,
}: {
  track: VideoTrack
  label: string
  mirror: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const toggleFullscreen = () => {
    const el = ref.current
    if (!el) return
    const doc = el.ownerDocument
    if (doc.fullscreenElement) void doc.exitFullscreen()
    else void el.requestFullscreen()
  }
  return (
    <div
      ref={ref}
      onDoubleClick={toggleFullscreen}
      className="group relative size-full bg-black"
      title="Clique duas vezes para tela cheia"
    >
      <ForeignVideoView track={track} mirror={mirror} />
      <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-black/60 px-2.5 py-1 text-sm font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
        {label}
      </div>
    </div>
  )
}
