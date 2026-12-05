import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import type { ElevatedInputStatus } from '../shared/ipc'

/**
 * Starts the administrator input helper (input-helper.ts) and talks to it
 * over a named pipe. Windows' UIPI hides keyboard and mouse input from a
 * normal app's hook while a program running as administrator has focus, so
 * push-to-talk and the sound shortcuts go deaf in such games; a hook in an
 * elevated process sees everything.
 *
 * Windows asks for confirmation (UAC) each time the helper starts, so it
 * starts at most once per run of the app (when the setting is turned on, or
 * the first time the hook is needed) and then idles until "start".
 */

export type HelperEventType = 'kd' | 'ku' | 'md' | 'mu'

interface Handlers {
  /** A key/mouse event the helper saw (`mods`: 1 Ctrl, 2 Alt, 4 Shift, 8 Windows). */
  onEvent(type: HelperEventType, code: number, mods: number): void
  /** The status changed (the input hook re-decides which hook to run). */
  onStatus(status: ElevatedInputStatus): void
}

/** Time for the user to answer Windows' confirmation and for the helper to connect. */
const CONNECT_TIMEOUT_MS = 90_000

let handlers: Handlers | null = null
let status: ElevatedInputStatus = 'off'
let server: Server | null = null
let socket: Socket | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let hookOn = false

export function setElevatedInputHandlers(next: Handlers) {
  handlers = next
}

export function elevatedInputStatus(): ElevatedInputStatus {
  return status
}

function setStatus(next: ElevatedInputStatus) {
  if (status === next) return
  status = next
  handlers?.onStatus(next)
}

function cleanup() {
  if (timer) clearTimeout(timer)
  timer = null
  server?.close()
  server = null
  socket?.destroy()
  socket = null
  hookOn = false
}

/** Single-quoted PowerShell string. */
const ps = (value: string) => `'${value.replace(/'/g, "''")}'`

/**
 * Runs `exe script args…` as administrator, as plain Node, hidden. Resolves
 * false when the user refuses Windows' confirmation (or it can't be shown).
 */
function launchElevated(script: string, args: string[]): Promise<boolean> {
  // The elevated PowerShell sets the variable that makes Share.exe (or
  // electron.exe in development) a plain Node, then starts it with the helper.
  const inner = [
    `$env:ELECTRON_RUN_AS_NODE = '1'`,
    `& ${[process.execPath, script, ...args].map(ps).join(' ')}`,
  ].join('; ')
  const encoded = Buffer.from(inner, 'utf16le').toString('base64')
  const outer =
    `Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden ` +
    `-ArgumentList '-NoProfile','-NonInteractive','-WindowStyle','Hidden','-EncodedCommand','${encoded}'`
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', outer],
      { windowsHide: true },
      (error) => {
        if (error) console.warn('[input] the administrator helper was not started', error.message)
        resolve(!error)
      },
    )
  })
}

function readLines(sock: Socket, onLine: (line: string) => void) {
  let buffer = ''
  sock.setEncoding('utf8')
  sock.on('data', (chunk: string) => {
    buffer += chunk
    let end: number
    while ((end = buffer.indexOf('\n')) >= 0) {
      onLine(buffer.slice(0, end).trim())
      buffer = buffer.slice(end + 1)
    }
    if (buffer.length > 256) sock.destroy()
  })
}

function onHelperLine(line: string) {
  const [type, code, mods] = line.split(' ')
  if (type !== 'kd' && type !== 'ku' && type !== 'md' && type !== 'mu') return
  const c = Number(code)
  const m = Number(mods)
  if (!Number.isInteger(c) || c < 0 || !Number.isInteger(m)) return
  handlers?.onEvent(type, c, m)
}

/** Starts the helper (Windows asks the user). No-op while it is starting or running. */
export function startElevatedInput() {
  if (process.platform !== 'win32' || status === 'starting' || status === 'running') return
  cleanup()
  setStatus('starting')
  const token = randomBytes(24).toString('hex')
  const pipe = `\\\\.\\pipe\\share-input-${randomBytes(12).toString('hex')}`

  const srv = createServer((sock) => {
    // One helper, and only the one holding the token.
    if (socket) return void sock.destroy()
    let trusted = false
    readLines(sock, (line) => {
      if (trusted) return onHelperLine(line)
      if (line !== `hello ${token}`) return void sock.destroy()
      trusted = true
      socket = sock
      if (timer) clearTimeout(timer)
      timer = null
      // Nobody else may connect now.
      srv.close()
      if (server === srv) server = null
      setStatus('running')
    })
    sock.on('error', () => sock.destroy())
    sock.on('close', () => {
      if (socket !== sock) return
      socket = null
      hookOn = false
      // The helper went away (killed, crashed): back to the normal hook.
      // Not restarted on its own, which would mean another confirmation.
      setStatus('failed')
    })
  })
  server = srv
  srv.on('error', (error) => {
    console.error('[input] helper pipe failed', error)
    cleanup()
    setStatus('failed')
  })
  srv.listen(pipe, () => {
    const script = join(__dirname, 'input-helper.js')
    void launchElevated(script, [pipe, token, String(process.pid)]).then((ok) => {
      if (server !== srv || status !== 'starting') return
      if (!ok) {
        cleanup()
        setStatus('denied')
        return
      }
      timer = setTimeout(() => {
        if (status !== 'starting') return
        cleanup()
        setStatus('failed')
      }, CONNECT_TIMEOUT_MS)
    })
  })
}

/** Runs or idles the helper's hook. */
export function setElevatedHook(on: boolean) {
  if (!socket || hookOn === on) return
  hookOn = on
  socket.write(on ? 'start\n' : 'stop\n')
}

/** Ends the helper (setting off, app quitting). */
export function stopElevatedInput() {
  // Ending the pipe is enough (the helper quits when it closes); "quit" says it outright.
  socket?.end('quit\n')
  socket = null
  cleanup()
  setStatus('off')
}
