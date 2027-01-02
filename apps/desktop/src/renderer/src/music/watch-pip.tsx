import { MonitorPlay, Undo2 } from 'lucide-react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useStageViews } from '@/room/room-ui'
import { useCall } from '@/stores/call'
import { goToCall } from '@/stores/nav'
import {
  ProgressBar,
  SearchingVideo,
  SpotifyIcon,
  TransportButtons,
  VolumeControl,
} from './music-controls'
import { useMusicControl } from './music-control'
import { useCurrentItem } from './music-store'
import { useCardDrag } from './use-card-drag'
import { YtPlayerSlot } from './yt-player'

/**
 * The watch party in a floating card while the call's stage is not on screen (a
 * text channel, another Portal...), so the video keeps playing. It starts in
 * the bottom-right corner and can be dragged anywhere in the window. It only
 * stops when the room pauses or the user leaves the call. At a mesa, whoever is
 * not the Mestre gets only the video and its volume.
 */
export function WatchPip() {
  const item = useCurrentItem()
  const stageOnScreen = useStageViews((s) => s.count > 0)
  const target = useCall((s) => s.target)
  const drag = useCardDrag('watchPip')
  const control = useMusicControl()

  if (!item || item.mode !== 'video' || stageOnScreen) return null

  const back = () => {
    if (target) goToCall(target)
  }

  return (
    <div
      role="region"
      aria-label="Watch party tocando"
      onDoubleClick={back}
      title="Arraste para mover. Clique duas vezes para voltar para a call"
      {...drag.handlers}
      style={drag.style}
      className={cn(
        'group animate-scale-in border-border fixed right-4 bottom-24 isolate z-30 aspect-video w-80 touch-none overflow-hidden rounded-2xl border bg-black shadow-2xl shadow-black/50 select-none',
        drag.dragging ? 'cursor-grabbing' : 'cursor-grab',
      )}
    >
      <YtPlayerSlot className="absolute inset-0 size-full" />
      {!item.videoId && <SearchingVideo />}

      {/* Name label */}
      {control && (
        <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-lg bg-black/60 px-2 py-1 text-xs font-medium text-white backdrop-blur transition-opacity group-hover:opacity-0">
          <MonitorPlay className="size-3.5 shrink-0" />
          {item.spotifyId && <SpotifyIcon className="size-3.5" />}
          <span className="truncate">{item.title}</span>
        </div>
      )}

      {/* Back to the call */}
      <div className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <Tooltip content="Voltar para a call" side="bottom">
          <button
            type="button"
            aria-label="Voltar para a call"
            onClick={back}
            onDoubleClick={(e) => e.stopPropagation()}
            className="flex size-8 items-center justify-center rounded-lg bg-black/55 text-white backdrop-blur transition-colors hover:bg-black/80 [&_svg]:size-4"
          >
            <Undo2 />
          </button>
        </Tooltip>
      </div>

      {/* Playback controls, for everyone in a voice channel */}
      <div
        onDoubleClick={(e) => e.stopPropagation()}
        className="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-gradient-to-t from-black/85 to-transparent px-3 pt-8 pb-2 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
      >
        {control && (
          <>
            <p className="truncate text-xs font-medium text-white">
              {item.spotifyId && <SpotifyIcon className="mr-1.5 size-3.5 align-[-2px]" />}
              {item.title}
              <span className="text-white/60"> · por {item.addedByName}</span>
            </p>
            <div data-no-drag className="cursor-default">
              <ProgressBar compact />
            </div>
          </>
        )}
        <div className="flex items-center justify-between">
          <div data-no-drag className="cursor-default">
            <VolumeControl />
          </div>
          {control && <TransportButtons />}
        </div>
      </div>
    </div>
  )
}
