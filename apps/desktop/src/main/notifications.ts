import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Notification, nativeImage, shell, type BrowserWindow } from 'electron'
import {
  IPC,
  type NativeNotification,
  type NotificationDiagnosis,
  type ShowNotificationResult,
} from '../shared/ipc'
import { createLog } from './log'
import { APP_ID, toastIdentityReady } from './windows-identity'

/**
 * Windows notifications, shown from the main process. Unlike the renderer's
 * HTML5 Notification, Electron's own reports when Windows refuses a toast
 * ("failed"), so a missing notification leaves a trace in
 * %APPDATA%\Share\logs\notifications.log instead of failing silently.
 */

const log = createLog('notifications', 'notifications.log')
const run = promisify(execFile)

/**
 * Kept alive so their click handlers survive garbage collection; a toast
 * moved to the notification center can still be clicked a while later.
 */
const live = new Map<string, Notification>()
const MAX_LIVE = 50

interface Options {
  getWindow: () => BrowserWindow | null
  showWindow: () => void
  /** The app icon (a real file), used when the renderer sends none. */
  icon: string
}

let options: Options | null = null

export function setupNotifications(opts: Options) {
  options = opts
}

function iconFor(icon: string | undefined, fallback: string) {
  if (icon?.startsWith('data:image/')) {
    const image = nativeImage.createFromDataURL(icon)
    if (!image.isEmpty()) return image
  }
  return fallback
}

export async function showNotification(n: NativeNotification): Promise<ShowNotificationResult> {
  if (!options) return { ok: false, error: 'not ready' }
  if (!Notification.isSupported()) {
    log.warn('not supported on this system')
    return { ok: false, error: 'unsupported' }
  }
  // Windows may drop the first toasts of an ID it doesn't know yet.
  await toastIdentityReady()
  const { getWindow, showWindow, icon } = options
  const toast = new Notification({
    title: n.title,
    body: n.body.slice(0, 200),
    icon: iconFor(n.icon, icon),
    // The app plays its own sound (and respects its volume).
    silent: true,
  })
  live.set(n.id, toast)
  while (live.size > MAX_LIVE) live.delete(live.keys().next().value as string)

  return new Promise((resolve) => {
    let settled = false
    const settle = (result: ShowNotificationResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    toast.on('show', () => settle({ ok: true }))
    toast.on('failed', (_e, error) => {
      log.error('Windows refused the notification:', error, `(app id ${APP_ID})`)
      live.delete(n.id)
      settle({ ok: false, error })
    })
    toast.on('click', () => {
      live.delete(n.id)
      showWindow()
      getWindow()?.webContents.send(IPC.notificationClick, n.id)
    })
    toast.show()
    // "show" isn't reported everywhere; don't keep the caller waiting.
    setTimeout(() => settle({ ok: true }), 3000)
  })
}

async function readDword(key: string, value: string): Promise<number | null> {
  try {
    const { stdout } = await run('reg', ['query', key, '/v', value], { windowsHide: true })
    const match = new RegExp(`${value}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i').exec(stdout)
    return match?.[1] ? parseInt(match[1], 16) : null
  } catch {
    // Not set: Windows' default (on).
    return null
  }
}

/** Why Windows would hide the app's notifications, as far as the registry tells. */
export async function diagnoseNotifications(): Promise<NotificationDiagnosis> {
  const supported = Notification.isSupported()
  if (process.platform !== 'win32') return { supported, globalOff: false, appOff: false }
  const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
  const [global, forApp] = await Promise.all([
    readDword(`${base}\\PushNotifications`, 'ToastEnabled'),
    readDword(`${base}\\Notifications\\Settings\\${APP_ID}`, 'Enabled'),
  ])
  const diagnosis = { supported, globalOff: global === 0, appOff: forApp === 0 }
  log.info('diagnosis', diagnosis, `(app id ${APP_ID})`)
  return diagnosis
}

export function openNotificationSettings() {
  return shell.openExternal('ms-settings:notifications')
}
