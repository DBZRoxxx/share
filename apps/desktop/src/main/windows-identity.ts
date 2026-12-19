import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { app, shell, type BrowserWindow } from 'electron'
import { DATA_DIR_NAME } from './data-dir'

/**
 * How Windows names and draws the app (notifications, taskbar).
 *
 * Windows caches the name and icon it resolves for an AppUserModelID (in
 * the notification database and the taskbar), and never refreshes them.
 * Development runs (electron.exe) used to share the installed app's ID, so
 * "com.dbzroxxx.share" is stuck as "Electron" with the Electron icon on
 * machines that ran them. The installed app therefore uses a fresh ID, and
 * development keeps its own.
 */
/**
 * The real installed app, as opposed to development (electron.exe) or a
 * packaged build run side by side for testing (--multi-instance). Only the
 * real app may register itself with Windows (ID, shortcuts, notification
 * name, share:// links): otherwise a test build, which may sit in any folder
 * and be deleted later, would take over the installed app's identity.
 */
export const IS_REAL_INSTALL = app.isPackaged && !process.argv.includes('--multi-instance')

export const APP_ID = IS_REAL_INSTALL ? 'com.dbzroxxx.share.desktop' : 'com.dbzroxxx.share.dev'
const DISPLAY_NAME = IS_REAL_INSTALL ? 'Tavernly' : 'Tavernly (dev)'

const run = promisify(execFile)

/**
 * Registers the notification identity explicitly (the documented way for
 * unpackaged desktop apps): toasts then say "Tavernly" with the app's icon,
 * whatever Windows cached before. The icon must be a real file, so it is
 * copied out of app.asar. Without this key Windows may drop the toasts of an
 * ID it has never seen, so development registers its own ID too (a separate
 * key, which never touches the installed app's).
 */
async function register(iconInAsar: string): Promise<void> {
  if (process.platform !== 'win32') return
  try {
    // The installed app's folder, not a test profile's: the registry is shared.
    // Development keeps the icon in its own profile (its ID is separate).
    const dir = IS_REAL_INSTALL
      ? join(app.getPath('appData'), DATA_DIR_NAME)
      : app.getPath('userData')
    const icon = join(dir, 'notification-icon.png')
    mkdirSync(dir, { recursive: true })
    const bytes = readFileSync(iconInAsar)
    if (!existsSync(icon) || !readFileSync(icon).equals(bytes)) copyFileSync(iconInAsar, icon)

    const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`
    const wanted: Record<string, string> = { DisplayName: DISPLAY_NAME, IconUri: icon }
    let current = ''
    try {
      current = (await run('reg', ['query', key], { windowsHide: true })).stdout
    } catch {
      // Key not there yet.
    }
    for (const [name, value] of Object.entries(wanted)) {
      const line = new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, 'm').exec(current)
      if (line?.[1]?.trim() === value) continue
      await run('reg', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], {
        windowsHide: true,
      })
    }
  } catch (error) {
    console.warn('[identity] could not register the notification identity', error)
  }
}

let registration: Promise<void> | null = null

/** Starts the registration once; notifications wait for it before the first toast. */
export function registerToastIdentity(iconInAsar: string): Promise<void> {
  registration ??= register(iconInAsar)
  return registration
}

/** Resolves once the notification identity is registered (or failed to be). */
export function toastIdentityReady(): Promise<void> {
  return registration ?? Promise.resolve()
}

/** Taskbar name, icon and relaunch target for a window, regardless of cached data. */
export function applyWindowIdentity(win: BrowserWindow): void {
  if (process.platform !== 'win32') return
  // In development the executable is electron.exe, and a test build may be
  // deleted: only the real app gives Windows a relaunch target.
  win.setAppDetails(
    IS_REAL_INSTALL
      ? {
          appId: APP_ID,
          appIconPath: process.execPath,
          appIconIndex: 0,
          relaunchCommand: `"${process.execPath}"`,
          relaunchDisplayName: DISPLAY_NAME,
        }
      : { appId: APP_ID },
  )
}

/**
 * The installer stamps its shortcuts (Start menu, desktop, pinned to the
 * taskbar) with the electron-builder appId. Point those that open this app
 * at APP_ID so the running window groups with them in the taskbar. Runs on
 * every start: an update reinstalls the shortcuts with the old ID.
 *
 * The icon is written explicitly too. The taskbar draws a window's button
 * with the icon of the Start menu shortcut that has its ID, and rewriting a
 * shortcut whose icon location reads back empty kept it empty: a blank page
 * on the taskbar. Shortcuts already left that way are repaired here.
 */
export function adoptShortcuts(): void {
  if (process.platform !== 'win32' || !IS_REAL_INSTALL) return
  const appData = app.getPath('appData')
  const folders = [
    join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    app.getPath('desktop'),
    join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  ]
  // The installer names its shortcuts Tavernly (an update renames the old
  // Share ones); a shortcut pinned to the taskbar keeps the name it had.
  const candidates = folders.flatMap((dir) => [join(dir, 'Tavernly.lnk'), join(dir, 'Share.lnk')])
  const exe = process.execPath.toLowerCase()
  for (const link of candidates) {
    try {
      if (!existsSync(link)) continue
      const current = shell.readShortcutLink(link)
      if (current.target.toLowerCase() !== exe) continue
      const iconOk = (current.icon ?? '').toLowerCase() === exe && (current.iconIndex ?? 0) === 0
      if (current.appUserModelId === APP_ID && iconOk) continue
      shell.writeShortcutLink(link, 'update', {
        ...current,
        appUserModelId: APP_ID,
        icon: process.execPath,
        iconIndex: 0,
      })
    } catch (error) {
      console.warn('[identity] could not update shortcut', link, error)
    }
  }
}
