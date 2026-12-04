import {
  LIVE_COLS,
  LIVE_MIN_H,
  LIVE_MIN_W,
  LIVE_ROWS,
  moveTile,
  placeTiles,
  snapRect,
  trimTiles,
  type LiveRect,
  type LiveTile,
} from '@share/shared/live-layout'
import { Track } from 'livekit-client'
import { GripHorizontal } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useElementSize } from '@/lib/use-element-size'
import { cn } from '@/lib/utils'
import { WatchTile } from '@/music/watch-tile'
import { useLiveLayout } from '@/stores/live-layout'
import { MediaTile } from './media-tile'
import { keyOf, type StageTile } from './stage-tiles'

/** Pixels the pointer must move before a drag starts, so a click or double-click still works. */
const DRAG_THRESHOLD = 4
const NO_TILES: LiveTile[] = []
const FILL: CSSProperties = { width: '100%', height: '100%' }
/** Controls inside a tile (volume, buttons) never start a drag. */
const INTERACTIVE = 'button, input, a, [role="slider"], [data-no-drag]'

type Px = { left: number; top: number; width: number; height: number }

/** The biggest 16:9 box that fits the stage: the grid's cells stay square at any window size. */
function fitStage(width: number, height: number) {
  const ratio = LIVE_COLS / LIVE_ROWS
  if (height <= 0 || width <= 0) return { width: 0, height: 0 }
  return width / height > ratio
    ? { width: height * ratio, height }
    : { width, height: width / ratio }
}

const toPx = (r: LiveRect, cell: number): Px => ({
  left: r.x * cell,
  top: r.y * cell,
  width: r.w * cell,
  height: r.h * cell,
})

function setPx(el: HTMLElement, px: Px) {
  el.style.left = `${px.left}px`
  el.style.top = `${px.top}px`
  el.style.width = `${px.width}px`
  el.style.height = `${px.height}px`
}

const sameRect = (a: LiveRect, b: LiveRect) =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h

/**
 * The stage in Modo Live: every tile where the user pinned it. Drag a tile to
 * move it, its corner to resize it; on release it snaps to an invisible grid
 * (a dashed outline shows where while dragging). The tile moved last goes on
 * top. People who left keep their place empty, newcomers take the first free
 * one.
 */
export function LiveCanvas({
  channelId,
  tiles,
  screenAudio,
}: {
  channelId: string
  tiles: StageTile[]
  screenAudio: Set<string>
}) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  const stage = fitStage(size.width, size.height)
  const cell = stage.width / LIVE_COLS
  const saved = useLiveLayout((s) => s.byChannel[channelId]?.tiles ?? NO_TILES)
  const setTiles = useLiveLayout((s) => s.setTiles)
  const canvasRef = useRef<HTMLDivElement>(null)
  const els = useRef(new Map<string, HTMLDivElement>())
  const [ghost, setGhost] = useState<LiveRect | null>(null)
  const [dragKey, setDragKey] = useState<string | null>(null)

  const presentKey = tiles.map(keyOf).join('\n')
  const placed = useMemo(
    () => placeTiles(saved, presentKey ? presentKey.split('\n') : []),
    [saved, presentKey],
  )
  // Newcomers keep the place they got, so they are there next time too.
  useEffect(() => {
    if (placed.length > saved.length) {
      setTiles(channelId, trimTiles(placed, presentKey.split('\n')))
    }
  }, [channelId, placed, saved.length, presentKey, setTiles])

  const byKey = new Map(placed.map((t, i) => [t.key, { rect: t, z: i + 1 }]))

  const commit = (key: string, rect: LiveRect) => setTiles(channelId, moveTile(placed, key, rect))

  const onPointerDown = (
    e: React.PointerEvent<HTMLElement>,
    key: string,
    mode: 'move' | 'resize',
  ) => {
    if (e.button !== 0 || cell <= 0) return
    if (mode === 'move' && (e.target as Element).closest(INTERACTIVE)) return
    const el = els.current.get(key)
    const tile = byKey.get(key)?.rect
    if (!el || !tile) return
    e.stopPropagation()
    const handle = e.currentTarget
    const pointerId = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    const start = toPx(tile, cell)
    const maxW = stage.width
    const maxH = stage.height
    let dragging = false
    let target: LiveRect = tile

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!dragging) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        dragging = true
        // Keeps getting the pointer over the watch party's player (an iframe).
        // Only once dragging: before that a click or double-click reaches the tile.
        handle.setPointerCapture(pointerId)
        setDragKey(key)
        setGhost(tile)
        canvasRef.current?.setAttribute('data-dragging', '')
        document.body.style.cursor = mode === 'move' ? 'grabbing' : 'nwse-resize'
        document.body.style.userSelect = 'none'
      }
      // The tile follows the pointer freely (inside the stage); the outline shows where it snaps.
      const px: Px =
        mode === 'move'
          ? {
              ...start,
              left: Math.min(Math.max(start.left + dx, 0), maxW - start.width),
              top: Math.min(Math.max(start.top + dy, 0), maxH - start.height),
            }
          : {
              ...start,
              width: Math.min(Math.max(start.width + dx, LIVE_MIN_W * cell), maxW - start.left),
              height: Math.min(Math.max(start.height + dy, LIVE_MIN_H * cell), maxH - start.top),
            }
      setPx(el, px)
      const next = snapRect({ x: px.left, y: px.top, w: px.width, h: px.height }, cell)
      if (!sameRect(next, target)) {
        target = next
        setGhost(next)
      }
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (!dragging) return
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      canvasRef.current?.removeAttribute('data-dragging')
      // Snap now: React only rewrites the style when the place changed.
      setPx(el, toPx(target, cell))
      setGhost(null)
      setDragKey(null)
      commit(key, target)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  /** Arrows move the focused tile one cell; with Shift they resize it. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>, key: string) => {
    if (e.target !== e.currentTarget) return
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ]
    const tile = byKey.get(key)?.rect
    if (!step || !tile) return
    e.preventDefault()
    const [dx, dy] = step as [number, number]
    commit(
      key,
      e.shiftKey
        ? { ...tile, w: tile.w + dx, h: tile.h + dy }
        : { ...tile, x: tile.x + dx, y: tile.y + dy },
    )
  }

  return (
    <div ref={ref} className="relative size-full min-h-0 min-w-0">
      <div
        ref={canvasRef}
        aria-label="Palco do Modo Live"
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 [&[data-dragging]_iframe]:pointer-events-none"
        style={{ width: stage.width, height: stage.height }}
      >
        {cell > 0 &&
          tiles.map((tile) => {
            const key = keyOf(tile)
            const at = byKey.get(key)
            if (!at) return null
            return (
              <div
                key={key}
                ref={(el) => {
                  if (el) els.current.set(key, el)
                  else els.current.delete(key)
                }}
                tabIndex={0}
                aria-roledescription="bloco móvel"
                title="Arraste para mover · puxe o canto para mudar o tamanho · setas movem, Shift+setas mudam o tamanho"
                onPointerDown={(e) => onPointerDown(e, key, 'move')}
                onKeyDown={(e) => onKeyDown(e, key)}
                className={cn(
                  'group/live focus-visible:ring-accent absolute touch-none rounded-xl p-[3px] outline-none focus-visible:ring-2',
                  dragKey === key ? 'cursor-grabbing' : 'cursor-grab',
                )}
                style={{ ...toPx(at.rect, cell), zIndex: dragKey === key ? 1000 : at.z }}
              >
                {tile.kind === 'watch' ? (
                  <WatchTile variant="main" clickToSpotlight={false} style={FILL} />
                ) : (
                  <MediaTile
                    trackRef={tile.ref}
                    variant="main"
                    clickToSpotlight={false}
                    fit={tile.ref.source === Track.Source.Camera ? 'cover' : 'contain'}
                    hasScreenAudio={screenAudio.has(tile.ref.participant.identity)}
                    style={FILL}
                  />
                )}
                {tile.kind === 'watch' && (
                  // The player is an iframe that keeps the pointer: drag the watch party by this grip.
                  <div
                    aria-hidden
                    onPointerDown={(e) => onPointerDown(e, key, 'move')}
                    className="absolute top-2 left-1/2 z-10 flex -translate-x-1/2 cursor-grab items-center rounded-full bg-black/60 px-3 py-0.5 text-white opacity-0 backdrop-blur transition-opacity group-hover/live:opacity-100"
                  >
                    <GripHorizontal className="size-4" />
                  </div>
                )}
                <div
                  aria-hidden
                  onPointerDown={(e) => onPointerDown(e, key, 'resize')}
                  className="absolute right-0 bottom-0 z-10 flex size-6 cursor-nwse-resize items-end justify-end p-1.5 opacity-0 transition-opacity group-hover/live:opacity-100"
                >
                  <span className="size-2.5 rounded-br-md border-r-2 border-b-2 border-white/90 drop-shadow" />
                </div>
              </div>
            )
          })}
        {ghost && (
          <div
            aria-hidden
            className="border-accent/80 bg-accent/10 pointer-events-none absolute rounded-xl border-2 border-dashed"
            style={{ ...toPx(ghost, cell), zIndex: 999 }}
          />
        )}
      </div>
    </div>
  )
}
