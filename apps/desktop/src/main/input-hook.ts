import type { ElevatedInputStatus, Hotkey, HotkeyRecordResult } from '../shared/ipc'
import {
  MOUSE_BUTTONS,
  NO_MODIFIERS,
  comboLabel,
  hasModifier,
  isModifierKey,
  isStandaloneAllowed,
  type Modifiers,
} from '../shared/hotkey-logic'
import {
  elevatedInputStartable,
  elevatedInputStatus,
  setElevatedHook,
  setElevatedInputHandlers,
  startElevatedInput,
  stopElevatedInput,
} from './elevated-input'
import { getSettings } from './settings'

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
 *
 * Games running as administrator: Windows hides input from this hook while
 * they have focus. With the "jogos como administrador" setting on (and its
 * one-time setup done), the same events come from an elevated helper
 * instead (elevated-input.ts), and this process's own hook stays off while
 * the helper runs.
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

/** Modifiers as the administrator helper sends them (1 Ctrl, 2 Alt, 4 Shift, 8 Windows). */
function modifierBits(bits: number): Modifiers {
  return { ctrl: !!(bits & 1), alt: !!(bits & 2), shift: !!(bits & 4), meta: !!(bits & 8) }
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

/** A key or button went down, seen by the local hook or the administrator helper. */
function down(event: InputEvent) {
  if (recording) {
    if (event.kind === 'key') {
      const result = recordKey(recording.mode, event.code, event.mods)
      if (result) finishRecording(result)
    } else if (MOUSE_BUTTONS.has(event.code)) {
      // Left/right clicks stay usable (e.g. to click "Cancelar").
      const mods = recording.mode === 'combo' ? event.mods : NO_MODIFIERS
      const label = mouseLabel(event.code)
      finishRecording({ status: 'ok', hotkey: hotkey('mouse', event.code, mods, label) })
    }
    return
  }
  for (const consumer of consumers) consumer.onDown(event)
}

function up(event: InputEvent) {
  for (const consumer of consumers) consumer.onUp(event)
}

const onKeyDown = (e: RawKeyEvent) => down({ kind: 'key', code: e.keycode, mods: modifiers(e) })
const onKeyUp = (e: RawKeyEvent) => up({ kind: 'key', code: e.keycode, mods: modifiers(e) })
const onMouseDown = (e: RawMouseEvent) =>
  down({ kind: 'mouse', code: Number(e.button), mods: modifiers(e) })
const onMouseUp = (e: RawMouseEvent) =>
  up({ kind: 'mouse', code: Number(e.button), mods: modifiers(e) })

let statusListener: ((status: ElevatedInputStatus) => void) | null = null

setElevatedInputHandlers({
  onEvent(type, code, bits) {
    const event: InputEvent = {
      kind: type === 'kd' || type === 'ku' ? 'key' : 'mouse',
      code,
      mods: modifierBits(bits),
    }
    if (type === 'kd' || type === 'md') down(event)
    else up(event)
  },
  onStatus(status) {
    // The helper came or went: switch hooks.
    syncInputHook()
    statusListener?.(status)
  },
})

/** Starts or stops this process's own hook. */
function setLocalHook(on: boolean) {
  const hook = loadHook()
  if (!hook || on === running) return
  try {
    if (on) {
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
    running = on
  } catch (error) {
    console.error('[input] could not start/stop the input hook', error)
  }
}

/**
 * Runs a hook only while something needs it: the administrator helper's when
 * it is running, this process's otherwise (also while the helper starts, or
 * when Windows refused it). Call after a consumer's state changes.
 */
export function syncInputHook() {
  const needed = !!recording || consumers.some((c) => c.needed())
  // The keyboard is needed with the setting on: start the helper (set up once, no prompt now).
  if (needed && getSettings().adminGames && elevatedInputStartable()) startElevatedInput()
  const viaHelper = elevatedInputStatus() === 'running'
  setElevatedHook(needed && viaHelper)
  setLocalHook(needed && !viaHelper)
}

/** The "jogos como administrador" setting changed, or the setup ran: (re)decide the hooks. */
export function applyElevatedInput() {
  // Back to "off": syncInputHook starts the helper again if the keyboard is needed and it's on.
  stopElevatedInput()
  syncInputHook()
}

export function onElevatedInputStatus(listener: (status: ElevatedInputStatus) => void) {
  statusListener = listener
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
