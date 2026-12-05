import type { WebContents } from 'electron'
import { matchesHotkey, parseHotkey } from '../shared/hotkey-logic'
import { IPC, type Hotkey, type HotkeyRecordResult } from '../shared/ipc'
import {
  addInputConsumer,
  cancelInputRecording,
  recordInput,
  syncInputHook,
  type InputEvent,
} from './input-hook'

/**
 * Global shortcuts of the painel de sons, on the shared input hook (see
 * input-hook.ts). Only listens while the renderer says the user is in a
 * Portal voice call, and only ever tells it which sound's shortcut fired.
 */

const MAX_BINDINGS = 100
const MAX_ID = 64

let target: WebContents | null = null
let active = false
let bindings: { id: string; hotkey: Hotkey }[] = []
/** Keys and buttons held down: a held key repeats keydown, but plays once. */
const held = new Set<string>()

const heldKey = (e: InputEvent) => `${e.kind}:${e.code}`

addInputConsumer({
  needed: () => active && bindings.length > 0,
  onDown(e) {
    if (!active) return
    const key = heldKey(e)
    if (held.has(key)) return
    held.add(key)
    const hit = bindings.find((b) => matchesHotkey(b.hotkey, e.kind, e.code, e.mods))
    if (hit && target && !target.isDestroyed()) target.send(IPC.soundHotkeyFired, hit.id)
  },
  onUp(e) {
    held.delete(heldKey(e))
  },
})

function parseBindings(value: unknown): { id: string; hotkey: Hotkey }[] {
  if (!Array.isArray(value)) return []
  const out: { id: string; hotkey: Hotkey }[] = []
  for (const item of value.slice(0, MAX_BINDINGS)) {
    if (!item || typeof item !== 'object') continue
    const { id, hotkey } = item as { id?: unknown; hotkey?: unknown }
    const parsed = parseHotkey(hotkey)
    if (typeof id !== 'string' || !id || id.length > MAX_ID || !parsed) continue
    out.push({ id, hotkey: parsed })
  }
  return out
}

export function configureSoundHotkeys(sender: WebContents, value: unknown) {
  const v = (value && typeof value === 'object' ? value : {}) as {
    active?: unknown
    bindings?: unknown
  }
  target = sender
  active = v.active === true
  bindings = active ? parseBindings(v.bindings) : []
  held.clear()
  syncInputHook()
}

export function recordSoundHotkey(sender: WebContents): Promise<HotkeyRecordResult> {
  target = sender
  return recordInput('combo')
}

export function cancelSoundHotkeyRecording() {
  cancelInputRecording()
}

export function stopSoundHotkeys() {
  cancelInputRecording()
  active = false
  bindings = []
  held.clear()
  syncInputHook()
}
