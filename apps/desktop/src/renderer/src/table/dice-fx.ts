import type { RollResult } from '@share/shared/chat'
import type DiceBox from '@3d-dice/dice-box-threejs'
import { useEffect } from 'react'
import type { ChatStore } from '@/room/chat-store'
import { usePrefs } from '@/stores/prefs'
import { useTables } from '@/stores/tables'
import { diceNotation } from './dice-notation'

/**
 * 3D dice rolling on screen when someone rolls at the mesa, like Foundry's
 * Dice So Nice: the dice land on the server's result (they only show it),
 * with the sound of dice on felt. One dice box for the whole app, laid over
 * the mesa's tabletop (the felt, `data-dice-area`), that never takes a click.
 */

/** How long the dice stay after landing. */
const LINGER_MS = 2600

const HOST_ID = 'share-dice'
let ready: Promise<DiceBox | null> | null = null
let soundsLoaded = false
let hide: ReturnType<typeof setTimeout> | null = null
/** Rolls wait their turn: each one is seen. */
let queue: Promise<void> = Promise.resolve()

function host(): HTMLDivElement {
  let el = document.getElementById(HOST_ID) as HTMLDivElement | null
  if (!el) {
    el = document.createElement('div')
    el.id = HOST_ID
    el.setAttribute('aria-hidden', 'true')
    Object.assign(el.style, {
      position: 'fixed',
      inset: '0',
      overflow: 'hidden',
      borderRadius: '20px',
      zIndex: '60',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 350ms ease',
    })
    document.body.appendChild(el)
  }
  return el
}

let watched: Element | null = null
const watcher = new ResizeObserver(() => fitHost())

/**
 * The dice layer covers the tabletop exactly (or the window, without one),
 * following it as it moves or resizes. The box itself only notices window
 * resizes, so one is announced when the area changes size.
 */
function fitHost() {
  const el = host()
  const area = document.querySelector('[data-dice-area]')
  if (area !== watched) {
    if (watched) watcher.unobserve(watched)
    if (area) watcher.observe(area)
    watched = area
  }
  const r = area?.getBoundingClientRect()
  const next = r
    ? {
        left: `${r.left + 8}px`,
        top: `${r.top + 8}px`,
        width: `${r.width - 16}px`,
        height: `${r.height - 16}px`,
      }
    : { left: '0px', top: '0px', width: '100vw', height: '100vh' }
  const resized = el.style.width !== next.width || el.style.height !== next.height
  Object.assign(el.style, { inset: 'auto', ...next })
  if (resized) window.dispatchEvent(new Event('resize'))
}

async function theBox(): Promise<DiceBox | null> {
  if (!ready) {
    ready = (async () => {
      // One canvas only: one left by an earlier box (a reload of this code)
      // would push the new one out of the window.
      host().replaceChildren()
      fitHost()
      const { default: Box } = await import('@3d-dice/dice-box-threejs')
      const prefs = usePrefs.getState().dice
      const created = new Box(`#${HOST_ID}`, {
        assetPath: './dice/',
        sounds: prefs.sound,
        volume: Math.round(prefs.volume * 100),
        theme_surface: 'green-felt',
        theme_customColorset: {
          name: 'share',
          foreground: '#1a120a',
          background: '#e0a43a',
          outline: '#1a120a',
          texture: 'none',
          material: 'plastic',
        },
        shadows: true,
        light_intensity: 0.9,
        gravity_multiplier: 400,
        baseScale: 100,
        strength: 1.3,
      })
      await created.initialize()
      for (const canvas of host().querySelectorAll('canvas')) {
        Object.assign(canvas.style, { position: 'absolute', inset: '0' })
      }
      soundsLoaded = prefs.sound
      return created
    })().catch((error: unknown) => {
      console.warn('[dice] no 3D dice', error)
      ready = null
      return null
    })
  }
  return ready
}

/** Rolls the dice of a result on screen (when the person wants them). */
export function showRoll(result: RollResult) {
  const prefs = usePrefs.getState().dice
  if (!prefs.animate || document.hidden) return
  const notation = diceNotation(result)
  if (!notation) return
  queue = queue.then(() => play(notation)).catch(() => {})
}

async function play(notation: string) {
  const b = await theBox()
  if (!b) return
  const prefs = usePrefs.getState().dice
  b.sounds = prefs.sound
  b.volume = Math.round(prefs.volume * 100)
  if (prefs.sound && !soundsLoaded) {
    await b.loadSounds().catch(() => {})
    soundsLoaded = true
  }
  const el = host()
  fitHost()
  if (hide) clearTimeout(hide)
  el.style.opacity = '1'
  await b.roll(notation)
  hide = setTimeout(() => {
    el.style.opacity = '0'
    hide = setTimeout(() => b.clearDice(), 400)
  }, LINGER_MS)
}

/** Rolls arriving at a mesa (its chat, and the viewer's own hidden rolls) roll on screen. */
export function useDiceRolls(channelId: string, store: ChatStore) {
  useEffect(() => {
    // What is already there (history) does not roll; only what arrives now.
    const seen = new Set(store.getState().messages.map((m) => m.payload.id))
    const offChat = store.subscribe((state) => {
      for (const m of state.messages) {
        if (seen.has(m.payload.id)) continue
        seen.add(m.payload.id)
        const p = m.payload
        if (p.kind === 'roll' && p.result && Date.now() - p.ts < 20_000) showRoll(p.result)
      }
    })
    let secrets = useTables.getState().secretRolls.length
    const offSecret = useTables.subscribe((state) => {
      const fresh = state.secretRolls.slice(secrets)
      secrets = state.secretRolls.length
      for (const r of fresh) if (r.channelId === channelId) showRoll(r.result)
    })
    return () => {
      offChat()
      offSecret()
    }
  }, [channelId, store])
}
