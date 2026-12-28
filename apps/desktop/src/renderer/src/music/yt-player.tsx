import { currentItem } from '@share/shared/music'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { usePrefs } from '@/stores/prefs'
import { needsSeek } from './music-logic'
import { YT_STATE, localPosition, roomPosition, useCurrentItem, useMusic } from './music-store'
import { PLAYER_ORIGIN, PLAYER_URL, musicActions } from './use-music'

/** A seek or load needs this long to settle before drift is measured again. */
const SETTLE_MS = 3000

interface PlayerEvent {
  source: 'share-player'
  type: 'ready' | 'time' | 'state' | 'ended' | 'error'
  videoId?: string | null
  t?: number
  state?: number
  code?: number
}

function isPlayerEvent(data: unknown): data is PlayerEvent {
  return (
    typeof data === 'object' && data !== null && (data as PlayerEvent).source === 'share-player'
  )
}

/*
 * One YouTube player for the whole call. The places that show the room's
 * video (the watch party tile, the corner player, the audio card) are slots:
 * the iframe is moved into whichever came last, with `moveBefore`, which keeps
 * the page inside it running. So going from the stage to a text channel and
 * back, or from the grid to the spotlight, never reloads the video.
 */
let frame: HTMLIFrameElement | null = null
/** Where the iframe waits while no slot is on screen: in view, so it isn't throttled. */
let park: HTMLDivElement | null = null
let hostActive = false
const slots: HTMLElement[] = []

type MovableParent = HTMLElement & { moveBefore?: (node: Node, child: Node | null) => void }

/** Moves the iframe under `parent` without reloading it, where the browser can. */
function moveFrame(f: HTMLIFrameElement, parent: MovableParent) {
  if (f.parentNode === parent) return
  if (typeof parent.moveBefore === 'function' && f.isConnected && parent.isConnected) {
    try {
      parent.moveBefore(f, null)
      return
    } catch (error) {
      console.warn('[music] could not move the player without reloading it', error)
    }
  }
  parent.appendChild(f)
}

function ensurePark(): HTMLDivElement {
  if (!park) {
    park = document.createElement('div')
    park.setAttribute('aria-hidden', 'true')
    park.style.cssText =
      'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;z-index:-1'
    document.body.appendChild(park)
  }
  return park
}

function ensureFrame(): HTMLIFrameElement {
  if (!frame) {
    frame = document.createElement('iframe')
    frame.title = 'Player do YouTube'
    frame.allow = 'autoplay; encrypted-media; picture-in-picture'
    frame.referrerPolicy = 'strict-origin-when-cross-origin'
    frame.tabIndex = -1
    // Play, pause and seek go through the room, never the player itself.
    frame.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none'
    // In the page before it loads, so the first move already keeps it.
    ensurePark().appendChild(frame)
    frame.src = PLAYER_URL
  }
  return frame
}

/** Puts the player in the newest slot, or parks it when there is none. */
function placeFrame() {
  if (!hostActive || !PLAYER_URL) return
  moveFrame(ensureFrame(), slots.at(-1) ?? ensurePark())
}

function postToPlayer(msg: Record<string, unknown>) {
  frame?.contentWindow?.postMessage({ target: 'share-player', ...msg }, PLAYER_ORIGIN)
}

/**
 * Where the room's video shows: the call's one player is moved in here while
 * this is the newest slot on screen. Give it the size and place the player
 * should take.
 */
export function YtPlayerSlot({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  // A layout effect: its cleanup runs before React takes the slot out of the
  // page, so the player leaves first and never goes off the page (a reload).
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    slots.push(el)
    placeFrame()
    return () => {
      const i = slots.lastIndexOf(el)
      if (i >= 0) slots.splice(i, 1)
      if (frame?.parentNode === el) placeFrame()
    }
  }, [])
  if (!PLAYER_URL) return null
  // No React children: the player is added by hand.
  return <div ref={ref} className={cn('overflow-hidden', className)} />
}

/**
 * Drives the call's YouTube player (inside the web app's player page) to
 * whatever the room is on. Mounted once per call: leaving it takes the player
 * away, and the sound with it.
 */
export function YtPlayerHost() {
  const [ready, setReady] = useState(false)
  const loaded = useRef<string | null>(null)
  const settledAt = useRef(0)

  const item = useCurrentItem()
  const playing = useMusic((s) => !!s.room?.playing)
  const syncSeq = useMusic((s) => s.syncSeq)
  const deafened = usePrefs((s) => s.deafened)
  const volume = usePrefs((s) => (s.musicMuted || deafened ? 0 : s.musicVolume))

  useLayoutEffect(() => {
    hostActive = true
    if (slots.length) placeFrame()
    return () => {
      hostActive = false
      frame?.remove()
      frame = null
      park?.remove()
      park = null
      loaded.current = null
      setReady(false)
    }
  }, [])

  // Reports from the player page.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame || e.source !== frame.contentWindow || e.origin !== PLAYER_ORIGIN) return
      if (!isPlayerEvent(e.data)) return
      const ev = e.data
      switch (ev.type) {
        case 'ready':
          setReady(true)
          break
        case 'time':
        case 'state':
          useMusic.setState({
            player: {
              videoId: ev.videoId ?? null,
              positionS: ev.t ?? 0,
              at: Date.now(),
              state: ev.state ?? YT_STATE.unstarted,
            },
          })
          break
        case 'ended':
          if (ev.videoId) musicActions.ended(ev.videoId)
          break
        case 'error':
          musicActions.failed(ev.videoId ?? null, ev.code ?? 0)
          break
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // A new song: load it at the room's position.
  useEffect(() => {
    if (!ready || !item?.videoId || loaded.current === item.id) return
    loaded.current = item.id
    settledAt.current = Date.now()
    const s = useMusic.getState()
    postToPlayer({
      cmd: 'load',
      videoId: item.videoId,
      startS: roomPosition(s),
      autoplay: !!s.room?.playing,
    })
  }, [ready, item])

  // Nothing to play (the queue ended or was cleared, or the song's video is
  // still being looked up): stay quiet, and load the next song afresh, even if
  // it is the same one again.
  useEffect(() => {
    if (!ready || item?.videoId) return
    loaded.current = null
    postToPlayer({ cmd: 'pause' })
  }, [ready, item])

  useEffect(() => {
    if (ready && item?.videoId) postToPlayer({ cmd: playing ? 'play' : 'pause' })
    // Only on play/pause changes; loads carry their own autoplay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, playing])

  useEffect(() => {
    if (ready) postToPlayer({ cmd: 'volume', volume: Math.round(volume * 100) })
  }, [ready, volume])

  // The room said where it is: seek back if this player drifted.
  useEffect(() => {
    if (!ready) return
    const s = useMusic.getState()
    const song = s.room ? currentItem(s.room) : undefined
    if (!song || s.player.videoId !== song.videoId) return
    // Over here, but the room is elsewhere on it (a queue of one song repeating).
    const ended = s.player.state === YT_STATE.ended
    if (!ended && Date.now() - settledAt.current < SETTLE_MS) return
    // seekTo on a cued video would start it: wait for play.
    if (s.player.state === YT_STATE.cued || s.player.state === YT_STATE.unstarted) return
    const expected = roomPosition(s)
    if (!needsSeek(localPosition(s), expected)) return
    settledAt.current = Date.now()
    postToPlayer({ cmd: 'seek', t: expected })
    if (ended && s.room?.playing) {
      postToPlayer({ cmd: 'play' })
      // Until the player reports, it isn't at the end anymore: a tick sent now
      // would take everyone back there.
      useMusic.setState({
        player: {
          ...s.player,
          positionS: expected,
          at: Date.now(),
          state: YT_STATE.buffering,
        },
      })
    }
  }, [ready, syncSeq])

  return null
}
