import { currentItem, youtubeThumb, type MusicEntry, type MusicMode } from '@share/shared/music'
import {
  Headphones,
  Loader2,
  MonitorPlay,
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Slider, Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usePrefs } from '@/stores/prefs'
import { formatTime } from './music-logic'
import { localPosition, useMusic } from './music-store'
import { musicActions } from './use-music'

/** Where the current song is, refreshed as the player reports (twice a second). */
export function usePlaybackPosition(): { positionS: number; durationS: number } {
  // Subscribing to these re-renders on every report and every room change.
  useMusic((s) => s.player.at)
  useMusic((s) => s.syncSeq)
  const durationS = useMusic((s) => (s.room ? (currentItem(s.room)?.durationS ?? 0) : 0))
  const positionS = localPosition()
  return { positionS: durationS ? Math.min(positionS, durationS) : positionS, durationS }
}

export function ModeIcon({ mode, className }: { mode: MusicMode; className?: string }) {
  const Icon = mode === 'video' ? MonitorPlay : Headphones
  return (
    <Icon
      className={cn('shrink-0', className)}
      aria-label={mode === 'video' ? 'Áudio e vídeo' : 'Só áudio'}
    />
  )
}

/** The video's thumbnail, or a placeholder while a Spotify song has no video yet. */
export function Cover({ item, className }: { item: MusicEntry; className?: string }) {
  if (item.videoId) {
    return (
      <img
        src={youtubeThumb(item.videoId)}
        alt=""
        loading="lazy"
        className={cn('object-cover', className)}
      />
    )
  }
  return (
    <span
      aria-hidden
      className={cn('bg-surface-3 text-muted flex items-center justify-center', className)}
    >
      <Music className="size-1/3 max-h-8" />
    </span>
  )
}

/** Covers the player while the current song's video is being looked up. */
export function SearchingVideo() {
  return (
    <div
      role="status"
      className="absolute inset-0 flex items-center justify-center gap-2 bg-black text-sm text-white/70"
    >
      <Loader2 className="size-4 animate-spin" />
      Procurando a música…
    </div>
  )
}

/** Marks a song that came from a Spotify link (YouTube plays it). */
export function SpotifyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      role="img"
      aria-label="Do Spotify"
      className={cn('inline-block shrink-0', className)}
    >
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <g fill="none" stroke="#000" strokeLinecap="round">
        <path d="M5.2 8.6c4.6-1.4 9.8-.9 13.6 1.4" strokeWidth="2.1" />
        <path d="M6 12.3c3.9-1.1 8.2-.7 11.4 1.2" strokeWidth="1.8" />
        <path d="M6.7 15.8c3.2-.9 6.7-.6 9.4 1" strokeWidth="1.5" />
      </g>
    </svg>
  )
}

/** Progress bar that seeks for the whole room when released. */
export function ProgressBar({ compact }: { compact?: boolean }) {
  const { positionS, durationS } = usePlaybackPosition()
  const [dragging, setDragging] = useState<number | null>(null)
  const live = durationS === 0
  const shown = dragging ?? positionS

  return (
    <div
      className={cn(
        'flex items-center gap-2 text-[11px] text-white/80 tabular-nums',
        compact && 'gap-1.5',
      )}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <span className="w-9 shrink-0 text-right">{formatTime(shown)}</span>
      {live ? (
        <span className="text-danger flex-1 text-center text-[10px] font-semibold tracking-wide uppercase">
          Ao vivo
        </span>
      ) : (
        <Slider
          className="flex-1"
          thumbLabel="Posição"
          min={0}
          max={durationS}
          step={1}
          value={[shown]}
          onValueChange={([v]) => setDragging(v ?? 0)}
          onValueCommit={([v]) => {
            setDragging(null)
            musicActions.seek(v ?? 0)
          }}
        />
      )}
      <span className="w-9 shrink-0">{live ? '' : formatTime(durationS)}</span>
    </div>
  )
}

function RoundButton({
  label,
  onClick,
  children,
  primary,
  disabled,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  primary?: boolean
  disabled?: boolean
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cn(
          'flex items-center justify-center rounded-full transition-colors disabled:opacity-40',
          primary
            ? 'size-9 bg-white text-black hover:bg-white/85 [&_svg]:size-4 [&_svg]:fill-current'
            : 'size-8 text-white/85 hover:bg-white/10 hover:text-white [&_svg]:size-4',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

export function TransportButtons() {
  const playing = useMusic((s) => !!s.room?.playing)
  const hasCurrent = useMusic((s) => !!(s.room && currentItem(s.room)))
  const hasNext = useMusic(
    (s) => !!s.room && (!!s.room.repeat || s.room.index + 1 < s.room.queue.length),
  )
  const hasQueue = useMusic((s) => !!s.room?.queue.length)
  return (
    <div className="flex items-center gap-1">
      <RoundButton label="Anterior" onClick={musicActions.prev} disabled={!hasQueue}>
        <SkipBack />
      </RoundButton>
      <RoundButton
        primary
        label={playing ? 'Pausar para todos' : 'Tocar para todos'}
        onClick={musicActions.togglePlay}
        disabled={!hasCurrent}
      >
        {playing ? <Pause /> : <Play />}
      </RoundButton>
      <RoundButton
        label={hasNext ? 'Próxima' : 'Encerrar'}
        onClick={musicActions.next}
        disabled={!hasCurrent}
      >
        <SkipForward />
      </RoundButton>
    </div>
  )
}

/** This computer's music volume (doesn't change it for anyone else). */
export function VolumeControl({ className }: { className?: string }) {
  const volume = usePrefs((s) => s.musicVolume)
  const muted = usePrefs((s) => s.musicMuted || s.musicVolume === 0)
  const set = usePrefs((s) => s.set)
  return (
    <div
      className={cn('flex items-center gap-1.5', className)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <RoundButton
        label={muted ? 'Ativar som (só para você)' : 'Silenciar (só para você)'}
        onClick={() =>
          set(muted ? { musicMuted: false, musicVolume: volume || 0.5 } : { musicMuted: true })
        }
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </RoundButton>
      <Slider
        className="w-20"
        min={0}
        max={1}
        step={0.01}
        value={[muted ? 0 : volume]}
        onValueChange={([v]) => set({ musicVolume: v ?? 0, musicMuted: false })}
      />
    </div>
  )
}
