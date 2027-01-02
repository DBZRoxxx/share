import { ListMusic, Maximize2, Minimize2, Music, Pause, Play } from 'lucide-react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useRoomUi } from '@/room/room-ui'
import { usePrefs } from '@/stores/prefs'
import {
  Cover,
  ModeIcon,
  ProgressBar,
  SpotifyIcon,
  TransportButtons,
  VolumeControl,
} from './music-controls'
import { useMusicControl } from './music-control'
import { useCurrentItem, useMusic } from './music-store'
import { useCardDrag } from './use-card-drag'
import { musicActions } from './use-music'
import { YtPlayerSlot } from './yt-player'

/**
 * Floating player while the room listens to audio only. It starts in the
 * bottom-right corner and can be dragged anywhere in the window.
 * The call's YouTube player sits invisible underneath the card (in view, so
 * the browser doesn't throttle it).
 */
export function AudioOverlay() {
  const item = useCurrentItem()
  const minimized = useMusic((s) => s.overlayMinimized)
  const setMinimized = useMusic((s) => s.setOverlayMinimized)
  const playing = useMusic((s) => !!s.room?.playing)
  const chatOpen = useRoomUi((s) => !!s.panel)
  const chatWidth = usePrefs((s) => s.chatWidth)
  const musicOpen = useRoomUi((s) => s.musicOpen)
  const toggleMusic = useRoomUi((s) => s.toggleMusic)
  const drag = useCardDrag('musicCard')
  const control = useMusicControl()

  if (!item || item.mode !== 'audio') return null

  // Clear of the chat and of the music panel, so it never covers them (until the user
  // picks a place for it).
  const right = 16 + (chatOpen ? chatWidth : 0) + (control && musicOpen ? 336 : 0)

  // At a mesa only the Mestre knows what plays: the others only set how loud.
  if (!control) {
    if (!playing) return null
    return (
      <div
        role="region"
        aria-label="Volume da música"
        {...drag.handlers}
        className={cn(
          'animate-scale-in border-border bg-surface/95 fixed bottom-24 isolate z-30 flex touch-none items-center gap-1.5 overflow-hidden rounded-full border py-1 pr-4 pl-3 shadow-2xl shadow-black/50 backdrop-blur select-none',
          drag.dragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
        style={drag.style ?? { right }}
      >
        <YtPlayerSlot className="absolute inset-0 -z-10 size-full opacity-0" />
        <Music className="text-muted size-3.5 shrink-0" aria-hidden />
        <div data-no-drag className="cursor-default">
          <VolumeControl />
        </div>
      </div>
    )
  }

  return (
    <div
      role="region"
      aria-label="Música tocando"
      {...drag.handlers}
      className={cn(
        'animate-scale-in border-border bg-surface/95 fixed bottom-24 isolate z-30 touch-none overflow-hidden border shadow-2xl shadow-black/50 backdrop-blur select-none',
        minimized ? 'rounded-full' : 'w-80 rounded-2xl',
        drag.dragging ? 'cursor-grabbing' : 'cursor-grab',
      )}
      style={drag.style ?? { right }}
    >
      <YtPlayerSlot className="absolute inset-0 -z-10 size-full opacity-0" />

      {minimized ? (
        <div className="flex items-center gap-2 py-1.5 pr-2 pl-1.5">
          <Cover
            item={item}
            className={cn(
              'size-8 shrink-0 rounded-full',
              playing && 'animate-[spin_8s_linear_infinite]',
            )}
          />
          {item.spotifyId && <SpotifyIcon className="size-3.5" />}
          <span className="max-w-40 truncate text-xs font-medium">{item.title}</span>
          <button
            type="button"
            aria-label={playing ? 'Pausar para todos' : 'Tocar para todos'}
            onClick={musicActions.togglePlay}
            className="hover:bg-surface-3 flex size-7 items-center justify-center rounded-full [&_svg]:size-3.5 [&_svg]:fill-current"
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <Tooltip content="Abrir player">
            <button
              type="button"
              aria-label="Abrir player"
              onClick={() => setMinimized(false)}
              className="text-muted hover:bg-surface-3 hover:text-fg flex size-7 items-center justify-center rounded-full [&_svg]:size-3.5"
            >
              <Maximize2 />
            </button>
          </Tooltip>
        </div>
      ) : (
        <div className="flex flex-col gap-2 p-3">
          <div className="flex items-start gap-3">
            <Cover item={item} className="aspect-video w-24 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm leading-snug font-medium" title={item.title}>
                {item.spotifyId && <SpotifyIcon className="mr-1.5 size-3.5 align-[-2px]" />}
                {item.title}
              </p>
              <p className="text-muted mt-0.5 flex items-center gap-1 truncate text-xs">
                <ModeIcon mode="audio" className="size-3" />
                <span className="truncate">
                  {!item.videoId && 'Procurando… · '}
                  {item.channel ? `${item.channel} · ` : ''}por {item.addedByName}
                </span>
              </p>
            </div>
            <Tooltip content="Minimizar">
              <button
                type="button"
                aria-label="Minimizar player"
                onClick={() => setMinimized(true)}
                className="text-muted hover:bg-surface-3 hover:text-fg -mt-1 -mr-1 rounded-lg p-1.5 [&_svg]:size-3.5"
              >
                <Minimize2 />
              </button>
            </Tooltip>
          </div>
          <div data-no-drag className="cursor-default">
            <ProgressBar compact />
          </div>
          <div className="flex items-center justify-between">
            <div data-no-drag className="cursor-default">
              <VolumeControl />
            </div>
            <TransportButtons />
            <Tooltip content="Fila">
              <button
                type="button"
                aria-label="Ver a fila"
                aria-pressed={musicOpen}
                onClick={toggleMusic}
                className={cn(
                  'flex size-8 items-center justify-center rounded-full transition-colors [&_svg]:size-4',
                  musicOpen ? 'bg-white/15 text-white' : 'text-white/85 hover:bg-white/10',
                )}
              >
                <ListMusic />
              </button>
            </Tooltip>
          </div>
        </div>
      )}
    </div>
  )
}
