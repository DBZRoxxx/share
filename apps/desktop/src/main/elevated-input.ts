import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { AdminGamesSetupResult, ElevatedInputStatus } from '../shared/ipc'
import { uiohookCodeFromVk } from '../shared/uiohook-keys'

/**
 * The keyboard helper for games run as administrator. Windows' UIPI hides
 * keyboard and mouse input from a normal app's hook while a program running
 * as administrator has focus (many games with anti-cheat), so push-to-talk
 * and the sound shortcuts would go deaf there; a hook in an elevated process
 * sees everything.
 *
 * The helper (native/input-helper/InputHelper.cs) is set up once, the only
 * time Windows asks: it copies itself to Program Files and registers an
 * on-demand task that runs it with the highest privileges. From then on Share
 * starts it through the Task Scheduler, with no prompt, only while the
 * keyboard is needed (in a call), and it exits when Share closes the pipe.
 * The helper only talks to the Share.exe it was set up for.
 */

/** What this Share speaks; a helper saying otherwise must be set up again. */
const HELPER_PROTOCOL = 1
const ERROR_CANCELLED = 1223
/** Time for the Task Scheduler to start the helper and for it to connect. */
const CONNECT_TIMEOUT_MS = 15_000

/** One task and pipe per Windows user and Share install (development included). */
const id = createHash('sha256')
  .update(
    `${process.env.USERDOMAIN ?? ''}\\${userInfo().username}|${process.execPath}`.toLowerCase(),
  )
  .digest('hex')
  .slice(0, 16)
const taskName = `Share Input Helper ${id}`
const pipePath = `\\\\.\\pipe\\share-input-${id}`

const installedExe = () =>
  join(
    process.env.ProgramFiles ?? 'C:\\Program Files',
    'Share',
    'InputHelper',
    'ShareInputHelper.exe',
  )

/** The helper that ships with this version (outside the asar: an exe can't run from inside it). */
const bundledExe = () =>
  join(
    app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'),
    'resources',
    'input-helper',
    'ShareInputHelper.exe',
  )

export type HelperEventType = 'kd' | 'ku' | 'md' | 'mu'

interface Handlers {
  /** A key/mouse event the helper saw, as uiohook codes (`mods`: 1 Ctrl, 2 Alt, 4 Shift, 8 Windows). */
  onEvent(type: HelperEventType, code: number, mods: number): void
  /** The status changed (the input hook re-decides which hook to run). */
  onStatus(status: ElevatedInputStatus): void
}

let handlers: Handlers | null = null
let status: ElevatedInputStatus = 'off'
let server: Server | null = null
let socket: Socket | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let hookOn = false
/** When it last failed: a failed helper is tried again a while later, not on every key binding change. */
let failedAt = 0
const RETRY_AFTER_MS = 60_000

export function setElevatedInputHandlers(next: Handlers) {
  handlers = next
}

export function elevatedInputStatus(): ElevatedInputStatus {
  return status
}

function setStatus(next: ElevatedInputStatus) {
  if (status === next) return
  status = next
  if (next === 'failed') failedAt = Date.now()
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

/** Runs a program without a window; resolves with its exit code (-1 when it couldn't run). */
function run(file: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (error) => {
      if (!error) return resolve(0)
      resolve(typeof error.code === 'number' ? error.code : -1)
    })
  })
}

/** The one-time setup was done: the helper is in Program Files and its task exists. */
export async function helperInstalled(): Promise<boolean> {
  if (process.platform !== 'win32' || !existsSync(installedExe())) return false
  return (await run('schtasks.exe', ['/query', '/tn', taskName])) === 0
}

/** The one-time setup: Windows asks the user (the prompt shows "Tavernly" and its icon). */
export async function setupHelper(): Promise<AdminGamesSetupResult> {
  if (process.platform !== 'win32') return 'failed'
  const exe = bundledExe()
  if (!existsSync(exe)) {
    console.error('[input] keyboard helper missing', exe)
    return 'failed'
  }
  // A running older helper gets replaced.
  stopElevatedInput()
  const code = await run(exe, ['--setup', '--id', id, '--share', process.execPath])
  if (code === 0) return 'ok'
  if (code === ERROR_CANCELLED) return 'declined'
  console.error('[input] keyboard helper setup failed with code', code)
  return 'failed'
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

/** `kd|ku <virtual key> <extended> <mods>` or `md|mu <button> <mods>`. */
function onHelperLine(line: string) {
  const [type, ...rest] = line.split(' ')
  const values = rest.map(Number)
  if (values.some((v) => !Number.isInteger(v) || v < 0)) return
  if ((type === 'kd' || type === 'ku') && values.length === 3) {
    const [vk = 0, extended = 0, mods = 0] = values
    const code = uiohookCodeFromVk(vk, extended === 1)
    if (code) handlers?.onEvent(type, code, mods)
  } else if ((type === 'md' || type === 'mu') && values.length === 2) {
    const [button = 0, mods = 0] = values
    handlers?.onEvent(type, button, mods)
  }
}

/** Whether the input hook should (re)start the helper now. */
export function elevatedInputStartable(): boolean {
  return status === 'off' || (status === 'failed' && Date.now() - failedAt > RETRY_AFTER_MS)
}

/** Starts the helper through its task (no prompt). No-op while it starts or runs. */
export function startElevatedInput() {
  if (process.platform !== 'win32' || status === 'starting' || status === 'running') return
  cleanup()
  setStatus('starting')
  void helperInstalled().then((installed) => {
    if (status !== 'starting') return
    if (!installed) return setStatus('not-installed')

    const srv = createServer((sock) => {
      // One helper at a time.
      if (socket) return void sock.destroy()
      let greeted = false
      readLines(sock, (line) => {
        if (greeted) return onHelperLine(line)
        const [word, version] = line.split(' ')
        if (word !== 'hello') return void sock.destroy()
        greeted = true
        if (timer) clearTimeout(timer)
        timer = null
        srv.close()
        if (server === srv) server = null
        if (Number(version) !== HELPER_PROTOCOL) {
          sock.end('quit\n')
          return setStatus('outdated')
        }
        socket = sock
        setStatus('running')
      })
      sock.on('error', () => sock.destroy())
      sock.on('close', () => {
        if (socket !== sock) return
        socket = null
        hookOn = false
        // The helper went away (ended in Task Manager, crashed): back to the normal hook.
        setStatus('failed')
      })
    })
    server = srv
    srv.on('error', (error) => {
      // Another Share of the same install (a second development instance) holds the pipe.
      console.warn('[input] keyboard helper pipe unavailable', error.message)
      cleanup()
      setStatus('failed')
    })
    srv.listen(pipePath, () => {
      void run('schtasks.exe', ['/run', '/tn', taskName]).then((code) => {
        if (server !== srv || status !== 'starting') return
        if (code !== 0) {
          console.warn('[input] could not start the keyboard helper task', code)
          cleanup()
          return setStatus('failed')
        }
        timer = setTimeout(() => {
          if (status !== 'starting') return
          cleanup()
          setStatus('failed')
        }, CONNECT_TIMEOUT_MS)
      })
    })
  })
}

/** Runs or idles the helper's hook. */
export function setElevatedHook(on: boolean) {
  if (!socket || hookOn === on) return
  hookOn = on
  socket.write(on ? 'start\n' : 'stop\n')
}

/** Ends the helper (setting off, setup, app quitting). */
export function stopElevatedInput() {
  // Ending the pipe is enough (the helper quits when it closes); "quit" says it outright.
  socket?.end('quit\n')
  socket = null
  cleanup()
  setStatus('off')
}
