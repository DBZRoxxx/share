import { isTrackReference, useTracks } from '@livekit/components-react'
import { placeTiles } from '@share/shared/live-layout'
import { Track } from 'livekit-client'
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  ListMusic,
  Radio,
  Video,
  VideoOff,
  RectangleHorizontal,
  RotateCcw,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { bestGrid } from '@/lib/layout'
import { useElementSize } from '@/lib/use-element-size'
import { cn } from '@/lib/utils'
import { useCurrentItem, useMusic } from '@/music/music-store'
import { WatchTile } from '@/music/watch-tile'
import { WatchPartyPanel } from '@/music/watch-party-panel'
import { useLiveLayout } from '@/stores/live-layout'
import { usePrefs } from '@/stores/prefs'
import { LiveCanvas } from './live-canvas'
import { LiveBackgroundButton } from './live-background'
import { MediaTile } from './media-tile'
import { WATCH_KEY, useRoomUi, useStageOnScreen } from './room-ui'
import { asTiles, keyOf, WATCH_TILE, type StageTile } from './stage-tiles'

const GAP = 8

/** Tiles laid out as large as possible (16:9) inside the available space. */
function TileGrid({ tiles, screenAudio }: { tiles: StageTile[]; screenAudio: Set<string> }) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const grid = bestGrid(tiles.length, size.width, size.height, 16 / 9, GAP)

  return (
    <div ref={ref} className="relative size-full min-h-0 min-w-0">
      <div
        className="absolute inset-0 flex flex-wrap content-center items-center justify-center"
        style={{ gap: GAP }}
      >
        {grid.cols > 0 &&
          tiles.map((tile) => {
            const style = { width: grid.tileWidth, height: grid.tileHeight }
            return tile.kind === 'watch' ? (
              <WatchTile key={WATCH_KEY} variant="main" style={style} />
            ) : (
              <MediaTile
                key={keyOf(tile)}
                trackRef={tile.ref}
                variant="main"
                hasScreenAudio={screenAudio.has(tile.ref.participant.identity)}
                style={style}
              />
            )
          })}
      </div>
    </div>
  )
}

/**
 * Everyone else while one tile is in the spotlight: a row under the stage,
 * scrolled with the arrows when it doesn't fit.
 */
function Carousel({ tiles, screenAudio }: { tiles: StageTile[]; screenAudio: Set<string> }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  const measure = useCallback(() => {
    const el = ref.current
    if (!el) return
    setEdges({
      start: el.scrollLeft <= 1,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    })
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const child of Array.from(el.children)) ro.observe(child)
    return () => ro.disconnect()
  }, [measure, tiles.length])
  const scroll = (dir: 1 | -1) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }
  return (
    <div aria-label="Outros na call" className="animate-fade-in relative h-28 shrink-0 xl:h-32">
      <div
        ref={ref}
        onScroll={measure}
        className="flex h-full [scrollbar-width:none] gap-2 overflow-x-auto overflow-y-hidden [&::-webkit-scrollbar]:hidden"
      >
        {tiles.map((tile) =>
          tile.kind === 'watch' ? (
            <WatchTile key={WATCH_KEY} variant="strip" />
          ) : (
            <MediaTile
              key={keyOf(tile)}
              trackRef={tile.ref}
              variant="strip"
              hasScreenAudio={screenAudio.has(tile.ref.participant.identity)}
            />
          ),
        )}
      </div>
      {!edges.start && (
        <CarouselArrow side="left" onClick={() => scroll(-1)}>
          <ChevronLeft />
        </CarouselArrow>
      )}
      {!edges.end && (
        <CarouselArrow side="right" onClick={() => scroll(1)}>
          <ChevronRight />
        </CarouselArrow>
      )}
    </div>
  )
}

function CarouselArrow({
  side,
  onClick,
  children,
}: {
  side: 'left' | 'right'
  onClick: () => void
  children: React.ReactNode
}) {
  const label = side === 'left' ? 'Anteriores' : 'Próximos'
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'border-border bg-surface-2/95 text-fg hover:bg-surface-3 absolute top-1/2 z-10 flex size-8 -translate-y-1/2 items-center justify-center rounded-full border shadow-lg backdrop-blur [&_svg]:size-4',
        side === 'left' ? 'left-1' : 'right-1',
      )}
    >
      {children}
    </button>
  )
}

/**
 * The call's tiles: a grid, or one in the spotlight with the others in a row.
 * In a voice channel (`liveChannelId`), Modo Live instead shows each tile
 * where the user pinned it.
 */
export function Stage({ liveChannelId }: { liveChannelId?: string } = {}) {
  useStageOnScreen()
  const live = useLiveLayout((s) => !!liveChannelId && !!s.byChannel[liveChannelId]?.live)
  const showOwnScreen = usePrefs((s) => s.showOwnScreen)
  const hideNoCamera = usePrefs((s) => s.hideNoCamera)
  const layout = useRoomUi((s) => s.layout)
  const spotlightKey = useRoomUi((s) => s.spotlightKey)
  const musicOpen = useRoomUi((s) => s.musicOpen)
  const watching = useCurrentItem()?.mode === 'video'

  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: false }).filter(
    (ref) => showOwnScreen || !ref.participant.isLocal,
  )
  const everyone = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  })
  // With the camera off a tile is just an avatar: the user may leave those out.
  const cameras = hideNoCamera
    ? everyone.filter((ref) => isTrackReference(ref) && !ref.publication.isMuted)
    : everyone
  const hidden = everyone.length - cameras.length
  const screenAudioRefs = useTracks([Track.Source.ScreenShareAudio], { onlySubscribed: false })
  const screenAudio = useMemo(
    () => new Set(screenAudioRefs.map((r) => r.participant.identity)),
    [screenAudioRefs],
  )

  // Local tiles go last so friends' screens get the prime spots.
  const sortedScreens = [...screens].sort(
    (a, b) => Number(a.participant.isLocal) - Number(b.participant.isLocal),
  )
  // The watch party takes the prime spot, ahead of shared screens.
  const shared: StageTile[] = [...(watching ? [WATCH_TILE] : []), ...asTiles(sortedScreens)]
  const all: StageTile[] = [...shared, ...asTiles(cameras)]
  // Spotlight: the chosen tile (or the first shared one, or anyone) big, the
  // others in the carousel. Grid: everyone the same size.
  const spotlit =
    layout === 'spotlight'
      ? (all.find((t) => keyOf(t) === spotlightKey) ?? shared[0] ?? all[0])
      : undefined
  const main: StageTile[] = spotlit ? [spotlit] : all
  const strip: StageTile[] = spotlit ? all.filter((t) => keyOf(t) !== keyOf(spotlit)) : []

  useEffect(() => {
    if (liveChannelId) void useLiveLayout.getState().load(liveChannelId)
  }, [liveChannelId])
  // Back to the first free places for everyone in the call, forgetting those who left.
  const resetLive = () =>
    liveChannelId &&
    useLiveLayout.getState().setTiles(liveChannelId, placeTiles([], all.map(keyOf)))

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <StageToolbar liveChannelId={liveChannelId} onResetLive={resetLive} hidden={hidden} />
      <div className="relative flex min-h-0 min-w-0 flex-1 gap-2 p-2 pt-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {all.length === 0 ? (
            <div className="text-muted flex flex-1 flex-col items-center justify-center gap-3 text-sm">
              <VideoOff className="size-8" />
              <p>Ninguém está com a câmera ligada.</p>
              <button
                type="button"
                onClick={() => usePrefs.getState().set({ hideNoCamera: false })}
                className="bg-surface-2 text-fg hover:bg-surface-3 rounded-lg px-3 py-1.5 text-xs"
              >
                Mostrar todos
              </button>
            </div>
          ) : live && liveChannelId ? (
            <LiveCanvas channelId={liveChannelId} tiles={all} screenAudio={screenAudio} />
          ) : (
            <>
              <div className="relative min-h-0 min-w-0 flex-1">
                <TileGrid tiles={main} screenAudio={screenAudio} />
              </div>
              {strip.length > 0 && <Carousel tiles={strip} screenAudio={screenAudio} />}
            </>
          )}
        </div>
        {musicOpen && <WatchPartyPanel />}
      </div>
    </div>
  )
}

/**
 * Top right of the stage, left to right: grid or spotlight, hide those without
 * a camera, Modo Live (voice channels) with its wallpaper and reset, and the
 * music and watch party panel.
 */
function StageToolbar({
  liveChannelId,
  onResetLive,
  hidden,
}: {
  liveChannelId?: string
  onResetLive: () => void
  /** How many people are left out for having their camera off. */
  hidden: number
}) {
  const hideNoCamera = usePrefs((s) => s.hideNoCamera)
  const layout = useRoomUi((s) => s.layout)
  const setLayout = useRoomUi((s) => s.setLayout)
  const live = useLiveLayout((s) => !!liveChannelId && !!s.byChannel[liveChannelId]?.live)
  const loaded = useLiveLayout((s) => !!liveChannelId && !!s.loaded[liveChannelId])
  return (
    <div className="flex h-10 shrink-0 items-center justify-end gap-1 px-2">
      {!live && (
        <StageButton
          label={layout === 'grid' ? 'Modo destaque' : 'Modo grade'}
          shortcut="Ctrl+Shift+L"
          onClick={() => setLayout(layout === 'grid' ? 'spotlight' : 'grid')}
        >
          {layout === 'grid' ? <RectangleHorizontal /> : <LayoutGrid />}
        </StageButton>
      )}
      <StageButton
        label={
          hideNoCamera
            ? `Mostrar quem está sem câmera${hidden > 0 ? ` (${hidden} escondido${hidden > 1 ? 's' : ''})` : ''}`
            : 'Esconder quem está sem câmera'
        }
        active={hideNoCamera}
        onClick={() => usePrefs.getState().set({ hideNoCamera: !hideNoCamera })}
      >
        {hideNoCamera ? <VideoOff /> : <Video />}
        {hideNoCamera && hidden > 0 && (
          <span className="bg-accent text-bg absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] leading-none font-bold">
            {hidden}
          </span>
        )}
      </StageButton>
      {liveChannelId && (
        <StageButton
          label={
            !loaded
              ? 'Modo Live: carregando suas posições…'
              : live
                ? 'Sair do Modo Live'
                : 'Modo Live: fixe cada câmera onde quiser (só na sua tela)'
          }
          active={live}
          disabled={!loaded}
          onClick={() => useLiveLayout.getState().setLive(liveChannelId, !live)}
        >
          <Radio />
        </StageButton>
      )}
      {live && liveChannelId && <LiveBackgroundButton channelId={liveChannelId} />}
      {live && (
        <StageButton label="Voltar todos para o primeiro lugar livre" onClick={onResetLive}>
          <RotateCcw />
        </StageButton>
      )}
      <MusicButton />
    </div>
  )
}

/** Opens the music and watch party panel: top right corner of a voice call and of a mesa. */
export function MusicButton() {
  const open = useRoomUi((s) => s.musicOpen)
  const playing = useMusic((s) => !!s.room?.playing)
  return (
    <StageButton
      label={open ? 'Fechar música e watch party' : 'Música e watch party'}
      shortcut="Ctrl+Shift+P"
      active={open}
      onClick={() => useRoomUi.getState().toggleMusic()}
    >
      <ListMusic />
      {playing && (
        <span
          className="bg-accent ring-bg absolute top-1 right-1 size-2 rounded-full ring-2"
          aria-label="Tocando"
        />
      )}
    </StageButton>
  )
}

function StageButton({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string
  shortcut?: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label} shortcut={shortcut} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'relative flex size-8 items-center justify-center rounded-lg transition-colors disabled:opacity-50 [&_svg]:size-4',
          active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}
