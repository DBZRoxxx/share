import type { Hotkey } from './ipc'

/** Pure rules of the global input bindings (no Electron, no native hook): unit tested. */

export interface Modifiers {
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export const NO_MODIFIERS: Modifiers = { ctrl: false, alt: false, shift: false, meta: false }

/** Mouse buttons allowed as a binding: middle and the two side buttons. */
export const MOUSE_BUTTONS = new Set([3, 4, 5])

const MODIFIER_KEYS = new Set([
  'Ctrl',
  'CtrlRight',
  'Alt',
  'AltRight',
  'Shift',
  'ShiftRight',
  'Meta',
  'MetaRight',
])

/** A modifier on its own never finishes a combination (uiohook key name). */
export function isModifierKey(name: string | undefined): boolean {
  return !!name && MODIFIER_KEYS.has(name)
}

const STANDALONE_KEYS = new Set([
  'Insert',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ScrollLock',
  'PrintScreen',
])

/**
 * Keys that may be a sound's shortcut without a modifier: nobody types them
 * in a game or a chat (F keys, the numeric keypad, the navigation block).
 * Letters, digits, space, arrows, Enter… need Ctrl, Alt, Shift or Windows.
 */
export function isStandaloneAllowed(name: string | undefined): boolean {
  if (!name) return false
  return /^F([1-9]|1\d|2[0-4])$/.test(name) || /^Numpad./.test(name) || STANDALONE_KEYS.has(name)
}

export function hasModifier(mods: Modifiers): boolean {
  return mods.ctrl || mods.alt || mods.shift || mods.meta
}

/** "Ctrl+Alt+1", "Shift+Mouse 4", "F9". */
export function comboLabel(mods: Modifiers, keyLabel: string): string {
  const parts: string[] = []
  if (mods.ctrl) parts.push('Ctrl')
  if (mods.alt) parts.push('Alt')
  if (mods.shift) parts.push('Shift')
  if (mods.meta) parts.push('Win')
  parts.push(keyLabel)
  return parts.join('+')
}

/** Exact match: Ctrl+1 doesn't fire on Ctrl+Shift+1, nor on 1 alone. */
export function matchesHotkey(
  hotkey: Hotkey,
  kind: Hotkey['kind'],
  code: number,
  mods: Modifiers,
): boolean {
  return (
    hotkey.kind === kind &&
    hotkey.code === code &&
    hotkey.ctrl === mods.ctrl &&
    hotkey.alt === mods.alt &&
    hotkey.shift === mods.shift &&
    hotkey.meta === mods.meta
  )
}

export function sameHotkey(a: Hotkey, b: Hotkey): boolean {
  return matchesHotkey(a, b.kind, b.code, b)
}

/** Checks a hotkey that came over IPC; null when it isn't one. */
export function parseHotkey(value: unknown): Hotkey | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<Hotkey>
  if (v.kind !== 'key' && v.kind !== 'mouse') return null
  if (typeof v.code !== 'number' || !Number.isInteger(v.code) || v.code < 0) return null
  if (v.kind === 'mouse' && !MOUSE_BUTTONS.has(v.code)) return null
  return {
    kind: v.kind,
    code: v.code,
    ctrl: v.ctrl === true,
    alt: v.alt === true,
    shift: v.shift === true,
    meta: v.meta === true,
    label: typeof v.label === 'string' ? v.label.slice(0, 48) : String(v.code),
  }
}
