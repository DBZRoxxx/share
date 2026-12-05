import type { Hotkey, HotkeyRecordResult } from '../shared/ipc'
import {
  MOUSE_BUTTONS,
  NO_MODIFIERS,
  comboLabel,
  hasModifier,
  isModifierKey,
  isStandaloneAllowed,
  type Modifiers,
} from '../shared/hotkey-logic'

/**
 * The global input hook (uiohook-napi), shared by push-to-talk and the painel
 * de sons shortcuts. Electron's globalShortcut takes the key away from other
 * apps and never reports releases, so a low-level hook watches the keyboard
 * and mouse instead, even while a game or another app has focus. It observes
 * without swallowing anything.
 *
 * Privacy: the hook only runs while a consumer needs it (push-to-talk on in a
 * room, shortcuts set in a Portal voice call) or while recording a binding,
 * and consumers only report their own bindings to the renderer. Other keys
 * never leave the main process, except the single key pressed while the user
 * is recording a binding.
 */

interface RawEvent {
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}
interface RawKeyEvent extends RawEvent {
  keycode: number
}
interface RawMouseEvent extends RawEvent {
  button: unknown
}
interface Hook {
  on(event: 'keydown' | 'keyup', listener: (e: RawKeyEvent) => void): this
  on(event: 'mousedown' | 'mouseup', listener: (e: RawMouseEvent) => void): this
  start(): void
  stop(): void
}
type HookModule = { uIOhook: Hook; UiohookKey: Record<string, number> }

let mod: HookModule | null | undefined
export function loadHook(): HookModule | null {
  if (mod !== undefined) return mod
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('uiohook-napi') as HookModule
  } catch (error) {
    console.error('[input] uiohook-napi unavailable', error)
    mod = null
  }
  return mod
}

const RECORD_TIMEOUT_MS = 10_000
const ESCAPE = 1

const KEY_LABELS: Record<string, string> = {
  Space: 'Espaço',
  Ctrl: 'Ctrl',
  CtrlRight: 'Ctrl direito',
  Alt: 'Alt',
  AltRight: 'Alt Gr',
  Shift: 'Shift',
  ShiftRight: 'Shift direito',
  Meta: 'Windows',
  MetaRight: 'Windows direito',
  CapsLock: 'Caps Lock',
  Backquote: "'",
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}

let keyNames: Map<number, string> | null = null
/** The uiohook name of a keycode ("A", "F9", "Numpad1"…), if known. */
function keyName(code: number): string | undefined {
  const hook = loadHook()
  if (!hook) return undefined
  if (!keyNames) {
    keyNames = new Map()
    for (const [name, value] of Object.entries(hook.UiohookKey)) {
      if (!keyNames.has(value)) keyNames.set(value, name)
    }
  }
  return keyNames.get(code)
}

function keyLabel(code: number): string {
  const name = keyName(code)
  if (!name) return `Tecla ${code}`
  return KEY_LABELS[name] ?? name.replace(/^Numpad(?=.)/, 'Num ')
}

function mouseLabel(button: number): string {
  return button === 3 ? 'Botão do meio' : `Mouse ${button}`
}

export interface InputEvent {
  kind: Hotkey['kind']
  /** uiohook keycode, or mouse button number. */
  code: number
  mods: Modifiers
}

export interface InputConsumer {
  /** Whether the hook must run for this consumer right now. */
  needed(): boolean
  onDown(e: InputEvent): void
  onUp(e: InputEvent): void
}

const consumers: InputConsumer[] = []

export function addInputConsumer(consumer: InputConsumer) {
  consumers.push(consumer)
}

/**
 * - `single`: the next key (modifiers ignored) or mouse button 3/4/5, as push-to-talk wants.
 * - `combo`: modifiers + a key or mouse button 3/4/5, or a key allowed alone.
 */
export type RecordMode = 'single' | 'combo'

let recording: {
  mode: RecordMode
  resolve: (result: HotkeyRecordResult) => void
  timer: ReturnType<typeof setTimeout>
} | null = null

let running = false
let listening = false

function modifiers(e: RawEvent): Modifiers {
  return {
    ctrl: e.ctrlKey === true,
    alt: e.altKey === true,
    shift: e.shiftKey === true,
    meta: e.metaKey === true,
  }
}

function finishRecording(result: HotkeyRecordResult) {
  if (!recording) return
  clearTimeout(recording.timer)
  recording.resolve(result)
  recording = null
  syncInputHook()
}

function hotkey(kind: Hotkey['kind'], code: number, mods: Modifiers, label: string): Hotkey {
  return { kind, code, ...mods, label: comboLabel(mods, label) }
}

/** What a key pressed while recording means. Undefined: keep waiting. */
function recordKey(
  mode: RecordMode,
  code: number,
  mods: Modifiers,
): HotkeyRecordResult | undefined {
  if (mode === 'single') {
    if (code === ESCAPE) return { status: 'cancelled' }
    return { status: 'ok', hotkey: hotkey('key', code, NO_MODIFIERS, keyLabel(code)) }
  }
  const name = keyName(code)
  // Ctrl, Alt… alone: the key of the combination is still to come.
  if (isModifierKey(name)) return undefined
  if (!hasModifier(mods)) {
    if (code === ESCAPE) return { status: 'cancelled' }
    if (!isStandaloneAllowed(name)) return { status: 'rejected', label: keyLabel(code) }
  }
  return { status: 'ok', hotkey: hotkey('key', code, mods, keyLabel(code)) }
}

function onKeyDown(e: RawKeyEvent) {
  const event: InputEvent = { kind: 'key', code: e.keycode, mods: modifiers(e) }
  if (recording) {
    const result = recordKey(recording.mode, event.code, event.mods)
    if (result) finishRecording(result)
    return
  }
  for (const consumer of consumers) consumer.onDown(event)
}

function onKeyUp(e: RawKeyEvent) {
  const event: InputEvent = { kind: 'key', code: e.keycode, mods: modifiers(e) }
  for (const consumer of consumers) consumer.onUp(event)
}

function onMouseDown(e: RawMouseEvent) {
  const button = Number(e.button)
  const event: InputEvent = { kind: 'mouse', code: button, mods: modifiers(e) }
  if (recording) {
    // Left/right clicks stay usable (e.g. to click "Cancelar").
    if (MOUSE_BUTTONS.has(button)) {
      const mods = recording.mode === 'combo' ? event.mods : NO_MODIFIERS
      finishRecording({ status: 'ok', hotkey: hotkey('mouse', button, mods, mouseLabel(button)) })
    }
    return
  }
  for (const consumer of consumers) consumer.onDown(event)
}

function onMouseUp(e: RawMouseEvent) {
  const event: InputEvent = { kind: 'mouse', code: Number(e.button), mods: modifiers(e) }
  for (const consumer of consumers) consumer.onUp(event)
}

/** Runs the hook only while something needs it. Call after a consumer's state changes. */
export function syncInputHook() {
  const hook = loadHook()
  if (!hook) return
  const needed = !!recording || consumers.some((c) => c.needed())
  if (needed === running) return
  try {
    if (needed) {
      if (!listening) {
        hook.uIOhook
          .on('keydown', onKeyDown)
          .on('keyup', onKeyUp)
          .on('mousedown', onMouseDown)
          .on('mouseup', onMouseUp)
        listening = true
      }
      hook.uIOhook.start()
    } else {
      hook.uIOhook.stop()
    }
    running = needed
  } catch (error) {
    console.error('[input] could not start/stop the input hook', error)
  }
}

/** Resolves with the next binding pressed. One recording at a time: a new one cancels the last. */
export function recordInput(mode: RecordMode): Promise<HotkeyRecordResult> {
  if (!loadHook()) return Promise.resolve({ status: 'cancelled' })
  finishRecording({ status: 'cancelled' })
  return new Promise((resolve) => {
    recording = {
      mode,
      resolve,
      timer: setTimeout(() => finishRecording({ status: 'cancelled' }), RECORD_TIMEOUT_MS),
    }
    syncInputHook()
  })
}

export function cancelInputRecording() {
  finishRecording({ status: 'cancelled' })
}
