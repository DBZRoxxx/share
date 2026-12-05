import { connect } from 'node:net'

/**
 * The administrator input helper. Windows doesn't let a normal app see the
 * keyboard while a program running as administrator has focus (many games
 * with anti-cheat do), so Share can start this script elevated, in its own
 * executable run as plain Node (ELECTRON_RUN_AS_NODE), to watch the keyboard
 * for it. See elevated-input.ts for the side that starts it.
 *
 *   Share.exe input-helper.js <pipe> <token> <parent pid>
 *
 * It does nothing on its own: it connects to Share's pipe, proves it was
 * started by Share (the token), runs the input hook only between "start" and
 * "stop", and passes each key and mouse button event on to Share, which keeps
 * the same rules as without it (only bindings reach the interface). It exits
 * as soon as Share goes away. Self-contained on purpose: nothing of the app
 * is loaded in the elevated process.
 */

interface RawEvent {
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}
interface Hook {
  on(event: 'keydown' | 'keyup', listener: (e: RawEvent & { keycode: number }) => void): this
  on(event: 'mousedown' | 'mouseup', listener: (e: RawEvent & { button: unknown }) => void): this
  start(): void
  stop(): void
}

const [pipe, token, parentArg] = process.argv.slice(2)
const parentPid = Number(parentArg)
if (!pipe || !token || !Number.isInteger(parentPid) || parentPid <= 0) process.exit(2)

let hook: Hook
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  hook = (require('uiohook-napi') as { uIOhook: Hook }).uIOhook
} catch {
  process.exit(3)
}

let running = false
const socket = connect(pipe)

function quit(): never {
  try {
    if (running) hook.stop()
  } catch {
    // Exiting anyway.
  }
  process.exit(0)
}

const mods = (e: RawEvent) =>
  (e.ctrlKey ? 1 : 0) | (e.altKey ? 2 : 0) | (e.shiftKey ? 4 : 0) | (e.metaKey ? 8 : 0)

function send(type: string, code: number, e: RawEvent) {
  if (socket.writable) socket.write(`${type} ${code} ${mods(e)}\n`)
}

hook
  .on('keydown', (e) => send('kd', e.keycode, e))
  .on('keyup', (e) => send('ku', e.keycode, e))
  .on('mousedown', (e) => send('md', Number(e.button), e))
  .on('mouseup', (e) => send('mu', Number(e.button), e))

function command(line: string) {
  try {
    if (line === 'start' && !running) {
      hook.start()
      running = true
    } else if (line === 'stop' && running) {
      hook.stop()
      running = false
    } else if (line === 'quit') {
      quit()
    }
  } catch {
    quit()
  }
}

socket.setEncoding('utf8')
socket.on('connect', () => socket.write(`hello ${token}\n`))
socket.on('error', quit)
socket.on('close', quit)
let buffer = ''
socket.on('data', (chunk: string) => {
  buffer += chunk
  let end: number
  while ((end = buffer.indexOf('\n')) >= 0) {
    command(buffer.slice(0, end).trim())
    buffer = buffer.slice(end + 1)
  }
  // Only short commands ever come: anything else isn't Share.
  if (buffer.length > 64) quit()
})

// Share crashed without closing the pipe: don't outlive it.
setInterval(() => {
  try {
    process.kill(parentPid, 0)
  } catch {
    quit()
  }
}, 3000)
