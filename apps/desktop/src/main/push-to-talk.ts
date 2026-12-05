import type { WebContents } from 'electron'
import { MOUSE_BUTTONS } from '../shared/hotkey-logic'
import { IPC, type PttBinding, type PttConfig } from '../shared/ipc'
import {
  addInputConsumer,
  cancelInputRecording,
  recordInput,
  syncInputHook,
  type InputEvent,
} from './input-hook'

/**
 * Global push-to-talk, on the shared input hook (see input-hook.ts): the
 * renderer only ever learns "pressed / released" for the chosen binding.
 */

let target: WebContents | null = null
let config: PttConfig = { active: false, binding: null }
let pressed = false

function send(value: boolean) {
  if (pressed === value) return
  pressed = value
  if (target && !target.isDestroyed()) target.send(IPC.pttState, value)
}

function matches(e: InputEvent): boolean {
  const b = config.binding
  return !!b && config.active && b.kind === e.kind && b.code === e.code
}

addInputConsumer({
  needed: () => config.active && !!config.binding,
  // Held keys repeat keydown; send() only reports changes.
  onDown: (e) => matches(e) && send(true),
  onUp: (e) => matches(e) && send(false),
})

function parseBinding(value: unknown): PttBinding | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<PttBinding>
  if (v.kind !== 'key' && v.kind !== 'mouse') return null
  if (typeof v.code !== 'number' || !Number.isInteger(v.code) || v.code < 0) return null
  if (v.kind === 'mouse' && !MOUSE_BUTTONS.has(v.code)) return null
  const label = typeof v.label === 'string' ? v.label.slice(0, 32) : String(v.code)
  return { kind: v.kind, code: v.code, label }
}

export function configurePtt(sender: WebContents, value: unknown) {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<PttConfig>
  target = sender
  const next: PttConfig = { active: v.active === true, binding: parseBinding(v.binding) }
  const changed =
    next.active !== config.active ||
    next.binding?.kind !== config.binding?.kind ||
    next.binding?.code !== config.binding?.code
  config = next
  if (changed) send(false)
  syncInputHook()
}

export async function recordPttBinding(sender: WebContents): Promise<PttBinding | null> {
  target = sender
  send(false)
  const result = await recordInput('single')
  if (result.status !== 'ok') return null
  const { kind, code, label } = result.hotkey
  return { kind, code, label }
}

export function cancelPttRecording() {
  cancelInputRecording()
}

export function stopPtt() {
  cancelInputRecording()
  config = { active: false, binding: null }
  pressed = false
  syncInputHook()
}
