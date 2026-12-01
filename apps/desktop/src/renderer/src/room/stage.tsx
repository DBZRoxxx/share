import { useTracks, type TrackReferenceOrPlaceholder } from '@livekit/components-react'
import { Track } from 'livekit-client'
import { ChevronLeft, ChevronRight, LayoutGrid, ListMusic, RectangleHorizontal } from 'lucide-react'
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { bestGrid } from '@/lib/layout'
import { cn } from '@/lib/utils'
import { useCurrentItem, useMusic } from '@/music/music-store'
import { WatchTile } from '@/music/watch-tile'
import { WatchPartyPanel } from '@/music/watch-party-panel'
import { usePrefs } from '@/stores/prefs'
import { MediaTile } from './media-tile'
import { WATCH_KEY, tileKey, useRoomUi } from './room-ui'

const GAP = 8

/** What the stage shows: people's cameras and screens, and the watch party. */
type StageTile = { kind: 'track'; ref: TrackReferenceOrPlaceholder } | { kind: 'watch' }

const WATCH_TILE: StageTile = { kind: 'watch' }

function keyOf(tile: StageTile): string {
  return tile.kind === 'watch' ? WATCH_KEY : tileKey(tile.ref.participant, tile.ref.source)
}

const asTiles = (refs: TrackReferenceOrPlaceholder[]): StageTile[] =>
  refs.map((ref) => ({ kind: 'track', ref }))

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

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

export function Stage() {
  const showOwnScreen = usePrefs((s) => s.showOwnScreen)
  const layout = useRoomUi((s) => s.layout)
  const spotlightKey = useRoomUi((s) => s.spotlightKey)
  const musicOpen = useRoomUi((s) => s.musicOpen)
  const watching = useCurrentItem()?.mode === 'video'

  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: false }).filter(
    (ref) => showOwnScreen || !ref.participant.isLocal,
  )
  const cameras = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }], {
    onlySubscribed: false,
  })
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

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <StageToolbar />
      <div className="relative flex min-h-0 min-w-0 flex-1 gap-2 p-2 pt-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="relative min-h-0 min-w-0 flex-1">
            <TileGrid tiles={main} screenAudio={screenAudio} />
          </div>
          {strip.length > 0 && <Carousel tiles={strip} screenAudio={screenAudio} />}
        </div>
        {musicOpen && <WatchPartyPanel />}
      </div>
    </div>
  )
}

/** Top right of the stage: grid or spotlight, and the music and watch party panel. */
function StageToolbar() {
  const layout = useRoomUi((s) => s.layout)
  const setLayout = useRoomUi((s) => s.setLayout)
  const musicOpen = useRoomUi((s) => s.musicOpen)
  const toggleMusic = useRoomUi((s) => s.toggleMusic)
  const playing = useMusic((s) => !!s.room?.playing)
  return (
    <div className="flex h-10 shrink-0 items-center justify-end gap-1 px-2">
      <StageButton
        label={layout === 'grid' ? 'Modo destaque' : 'Modo grade'}
        shortcut="Ctrl+Shift+L"
        onClick={() => setLayout(layout === 'grid' ? 'spotlight' : 'grid')}
      >
        {layout === 'grid' ? <RectangleHorizontal /> : <LayoutGrid />}
      </StageButton>
      <StageButton
        label={musicOpen ? 'Fechar música e watch party' : 'Música e watch party'}
        active={musicOpen}
        onClick={toggleMusic}
      >
        <ListMusic />
        {playing && (
          <span
            className="bg-accent ring-bg absolute top-1 right-1 size-2 rounded-full ring-2"
            aria-label="Tocando"
          />
        )}
      </StageButton>
    </div>
  )
}

function StageButton({
  label,
  shortcut,
  active,
  onClick,
  children,
}: {
  label: string
  shortcut?: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label} shortcut={shortcut} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'relative flex size-8 items-center justify-center rounded-lg transition-colors [&_svg]:size-4',
          active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}
