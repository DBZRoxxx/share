// First: pins the data folder before any other module can read it.
import './data-dir'
import { join, resolve } from 'node:path'
import { DEV_PROTOCOL } from '@share/shared/auth-link'
import { PROTOCOL } from '@share/shared/room'
import { app, BrowserWindow, ipcMain, nativeTheme, screen, session, shell } from 'electron'
import icon from '../../resources/icon.png?asset'
import { IPC, type AppInfo, type MainSettings } from '../shared/ipc'
import { getAudioSupport, startAppAudio, stopAppAudio } from './app-audio'
import { installDisplayMediaHandler, listSources, selectSource } from './capture'
import { activeRendererEntry, cleanupHotBundles, currentVersion, markActiveBad } from './hot-update'
import {
  elevatedInputStatus,
  helperInstalled,
  setupHelper,
  stopElevatedInput,
} from './elevated-input'
import { applyElevatedInput, onElevatedInputStatus } from './input-hook'
import { cancelPttRecording, configurePtt, recordPttBinding, stopPtt } from './push-to-talk'
import {
  cancelSoundHotkeyRecording,
  configureSoundHotkeys,
  recordSoundHotkey,
  stopSoundHotkeys,
} from './sound-hotkeys'
import { applyLoginItem, canOpenAtLogin, launchedHidden } from './login-item'
import {
  diagnoseNotifications,
  openNotificationSettings,
  setupNotifications,
  showNotification,
} from './notifications'
import { consumeResume } from './resume'
import { getSettings, updateSettings } from './settings'
import { applyTaskbarBadge, setTaskbarBadge } from './taskbar-badge'
import { AppTray } from './tray'
import {
  applyUpdate,
  checkForUpdates,
  checkIfStale,
  getUpdateStatus,
  setupAutoUpdates,
} from './updater'
import {
  adoptShortcuts,
  APP_ID,
  applyWindowIdentity,
  IS_REAL_INSTALL,
  registerToastIdentity,
} from './windows-identity'

// ---------------------------------------------------------------------------
// Dev helpers: `--multi-instance --profile=2` runs a second, isolated client on
// the same machine (own storage, no single-instance lock) to test calls locally.
// ---------------------------------------------------------------------------
const multiInstance = process.argv.includes('--multi-instance')
const profileArg = process.argv.find((a) => a.startsWith('--profile='))?.split('=')[1] ?? null
const profile = profileArg && /^[\w-]+$/.test(profileArg) ? profileArg : null
if (profile) app.setPath('userData', `${app.getPath('userData')}-${profile}`)

const BG_COLOR = '#14100c'
let mainWindow: BrowserWindow | null = null
/** True once the app is really quitting (tray menu, update, OS shutdown). */
let isQuitting = false
/** Started with Windows: the first window stays in the notification area until opened. */
let startHidden = launchedHidden
const tray = new AppTray(icon, () => mainWindow, showMainWindow)

function showMainWindow() {
  const win = mainWindow
  if (!win) {
    if (app.isReady()) createWindow()
    return
  }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
let pendingDeepLink: string | null = findDeepLink(process.argv)

/** Dev builds answer to their own scheme so they never take links meant for the installed app. */
const LINK_SCHEME = app.isPackaged ? PROTOCOL : DEV_PROTOCOL

function findDeepLink(argv: string[]): string | null {
  return argv.find((arg) => arg.startsWith(`${LINK_SCHEME}://`)) ?? null
}

function deliverDeepLink(url: string) {
  if (mainWindow && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send(IPC.deepLinkOpen, url)
  } else {
    pendingDeepLink = url
  }
  showMainWindow()
}

// ---------------------------------------------------------------------------
// Single instance + share:// protocol
// ---------------------------------------------------------------------------
// The lock is per userData folder: a --profile instance has its own, so links
// opened with its flags reach it. Only --multi-instance without a profile
// shares the folder and goes without.
if ((!multiInstance || profile) && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const url = findDeepLink(argv)
    if (url) deliverDeepLink(url)
    else showMainWindow()
  })

  // The installer registers the protocol too; registering at runtime keeps it
  // pointing at the current install. Skipped in dev so it doesn't hijack links.
  if (IS_REAL_INSTALL) app.setAsDefaultProtocolClient(PROTOCOL)
  else claimDevProtocol()

  app.whenReady().then(onReady)
}

/**
 * Dev: sign-in comes back through share-dev://, opened by this electron with
 * this app path and this instance's profile. With several dev instances the
 * last one to claim it gets the links, so starting a sign-in claims it again.
 */
function claimDevProtocol() {
  if (app.isPackaged || !process.defaultApp || !process.argv[1]) return
  const args = [resolve(process.argv[1])]
  if (profile) args.push('--multi-instance', `--profile=${profile}`)
  app.setAsDefaultProtocolClient(DEV_PROTOCOL, process.execPath, args)
}

/** Links the app may open in the browser: https, plus the local web server in dev (sign-in). */
function isExternalUrl(url: string): boolean {
  if (/^https:\/\//i.test(url)) return true
  return !app.isPackaged && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url)
}

function isAppUrl(url: string): boolean {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) return url.startsWith(devUrl)
  return url.startsWith('file://')
}

let rendererIsReady = false
let adminGamesOffered = false

/**
 * The first time the window is visible (not while started hidden with
 * Windows), offers the one-time setup of the keyboard helper for games run as
 * administrator, unless it's done or turned off. The interface explains it
 * before Windows asks; once per run of the app.
 */
async function offerAdminGamesSetup() {
  if (adminGamesOffered || !rendererIsReady || !mainWindow?.isVisible()) return
  if (process.platform !== 'win32' || !getSettings().adminGames) return
  adminGamesOffered = true
  if (await helperInstalled()) return
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.inputSetupPrompt)
}

/** Stops everything listening to the global input hook (push-to-talk, sound shortcuts). */
function stopInput() {
  stopPtt()
  stopSoundHotkeys()
}

function createWindow() {
  nativeTheme.themeSource = 'dark'
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: BG_COLOR,
    title: 'Tavernly',
    icon,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: BG_COLOR, symbolColor: '#c9b993', height: 40 },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // Keep decoding/encoding streams at full rate while minimized or behind
      // a pop-out window.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  mainWindow = win
  applyWindowIdentity(win)
  // Pop-out stream windows group with the app in the taskbar too.
  win.webContents.on('did-create-window', (child) => applyWindowIdentity(child))

  win.once('ready-to-show', () => {
    if (startHidden) startHidden = false
    else win.show()
  })
  // The app lives in the tray for days: look for updates when the user comes back to it.
  win.on('show', checkIfStale)
  win.on('show', () => void offerAdminGamesSetup())
  win.on('show', () => applyTaskbarBadge(win))
  win.on('focus', checkIfStale)

  // Closing hides to the notification area so a call keeps going.
  win.on('close', (event) => {
    if (isQuitting || !getSettings().closeToTray) return
    event.preventDefault()
    win.hide()
    if (!getSettings().trayHintShown) {
      tray.showHint()
      updateSettings({ trayHintShown: true })
    }
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
    stopAppAudio()
    stopInput()
    // Pop-out windows belong to the main window's session; close them too.
    for (const other of BrowserWindow.getAllWindows()) other.close()
  })

  // A reload (interface update) or crash drops the room: stop the input hook
  // until the new page turns push-to-talk (and the sound shortcuts) back on.
  win.webContents.on('did-navigate', () => stopInput())
  win.webContents.on('render-process-gone', () => stopInput())

  win.webContents.on('did-finish-load', () => {
    if (profile) win.setTitle(`Tavernly (perfil ${profile})`)
  })

  // Pop-out stream windows are same-origin `about:blank` children the renderer
  // fills via a React portal. Everything else opens in the system browser.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url === 'about:blank' && frameName.startsWith('popout-')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1280,
          height: 760,
          minWidth: 320,
          minHeight: 200,
          backgroundColor: '#000000',
          autoHideMenuBar: true,
          icon,
          webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
        },
      }
    }
    if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault()
  })

  win.webContents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted by a newer navigation */) return
    console.error('[window] load failed', code, description, url)
    if (rendererWatchdog) revertToBuiltInRenderer()
  })

  loadRenderer(win, activeRendererEntry())
}

// ---------------------------------------------------------------------------
// Renderer loading. An interface update may replace the built-in renderer; if
// it doesn't come up, fall back to the built-in one and never use it again.
// ---------------------------------------------------------------------------
const RENDERER_START_TIMEOUT_MS = 20_000
let rendererWatchdog: NodeJS.Timeout | null = null

function clearWatchdog() {
  if (rendererWatchdog) clearTimeout(rendererWatchdog)
  rendererWatchdog = null
}

function revertToBuiltInRenderer() {
  clearWatchdog()
  markActiveBad()
  if (mainWindow) loadRenderer(mainWindow, null)
}

function loadRenderer(win: BrowserWindow, hotEntry: string | null) {
  clearWatchdog()
  // The page (and anything it was capturing) goes away; pop-outs belong to it.
  stopAppAudio()
  for (const other of BrowserWindow.getAllWindows()) if (other !== win) other.close()

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (hotEntry) {
    rendererWatchdog = setTimeout(revertToBuiltInRenderer, RENDERER_START_TIMEOUT_MS)
    void win.loadFile(hotEntry)
  } else if (!app.isPackaged && devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'display-capture',
  'fullscreen',
  'clipboard-sanitized-write',
  'speaker-selection',
  'notifications',
])

function configureSession() {
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL()
    callback((isAppUrl(url) || url === 'about:blank') && ALLOWED_PERMISSIONS.has(permission))
  })
  ses.setPermissionCheckHandler((_webContents, permission) => ALLOWED_PERMISSIONS.has(permission))
  installDisplayMediaHandler(ses)
}

function registerIpc() {
  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    version: currentVersion(),
    shellVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    profile,
    canOpenAtLogin: canOpenAtLogin(),
  }))
  ipcMain.handle(IPC.openExternal, (_e, url: unknown) => {
    if (typeof url !== 'string' || !isExternalUrl(url)) return
    // The browser's answer must come back to this instance, not another dev one.
    if (/\/api\/auth\/[^/]+\/start[/?]/.test(url)) claimDevProtocol()
    return shell.openExternal(url)
  })

  ipcMain.handle(IPC.getSources, () => listSources())
  ipcMain.handle(IPC.selectSource, (_e, sourceId: unknown, systemAudio: unknown) => {
    if (typeof sourceId !== 'string') throw new Error('sourceId inválido')
    selectSource(sourceId, systemAudio === true)
  })
  ipcMain.handle(IPC.audioSupport, () => getAudioSupport())
  ipcMain.handle(IPC.startAppAudio, (event, sourceId: unknown) => {
    if (typeof sourceId !== 'string') throw new Error('sourceId inválido')
    return startAppAudio(event.sender, sourceId)
  })
  ipcMain.handle(IPC.stopAppAudio, () => stopAppAudio())

  ipcMain.handle(IPC.consumeDeepLink, () => {
    const url = pendingDeepLink
    pendingDeepLink = null
    return url
  })
  ipcMain.handle(IPC.showWindow, () => showMainWindow())
  ipcMain.handle(IPC.notificationShow, (_e, n: unknown) => {
    const v = (typeof n === 'object' && n ? n : {}) as Record<string, unknown>
    if (typeof v.id !== 'string' || typeof v.title !== 'string') {
      throw new Error('notificação inválida')
    }
    return showNotification({
      id: v.id.slice(0, 200),
      title: v.title.slice(0, 200),
      body: typeof v.body === 'string' ? v.body : '',
      icon: typeof v.icon === 'string' ? v.icon : undefined,
    })
  })
  ipcMain.handle(IPC.notificationDiagnose, () => diagnoseNotifications())
  ipcMain.handle(IPC.notificationSettings, () => openNotificationSettings())
  ipcMain.handle(IPC.setBadge, (_e, count: unknown, image: unknown) =>
    setTaskbarBadge(mainWindow, count, image),
  )
  ipcMain.handle(IPC.setRoom, (_e, roomId: unknown, name: unknown) => {
    tray.setRoom(
      typeof roomId === 'string' && roomId ? roomId : null,
      typeof name === 'string' && name ? name.slice(0, 64) : null,
    )
  })
  ipcMain.handle(IPC.rendererReady, (event) => {
    if (event.sender !== mainWindow?.webContents) return
    clearWatchdog()
    rendererIsReady = true
    void offerAdminGamesSetup()
  })
  ipcMain.handle(IPC.consumeResume, () => consumeResume())
  ipcMain.handle(IPC.getSettings, () => getSettings())
  ipcMain.handle(IPC.setSettings, (_e, partial: unknown) => {
    const changes: Partial<MainSettings> = typeof partial === 'object' && partial ? partial : {}
    const next = updateSettings(changes)
    if (typeof changes.openAtLogin === 'boolean') applyLoginItem(next.openAtLogin)
    if (typeof changes.adminGames === 'boolean') applyElevatedInput()
    return next
  })
  ipcMain.handle(IPC.inputElevatedStatus, async () => {
    const status = elevatedInputStatus()
    // Not started yet this run: say whether the one-time setup is still to do.
    if (status === 'off' && getSettings().adminGames && !(await helperInstalled()))
      return 'not-installed'
    return status
  })
  ipcMain.handle(IPC.inputSetup, async () => {
    // Done before (turned off and on again): no need for Windows to ask again.
    const done = elevatedInputStatus() !== 'outdated' && (await helperInstalled())
    const result = done ? 'ok' : await setupHelper()
    if (result === 'ok') updateSettings({ adminGames: true })
    else if (result === 'declined') updateSettings({ adminGames: false })
    applyElevatedInput()
    return result
  })
  onElevatedInputStatus((status) => {
    if (mainWindow && !mainWindow.isDestroyed())
      mainWindow.webContents.send(IPC.inputElevatedStatusChanged, status)
  })

  ipcMain.handle(IPC.pttConfigure, (event, config: unknown) => configurePtt(event.sender, config))
  ipcMain.handle(IPC.pttRecord, (event) => recordPttBinding(event.sender))
  ipcMain.handle(IPC.pttCancelRecord, () => cancelPttRecording())
  ipcMain.handle(IPC.soundHotkeysConfigure, (event, config: unknown) =>
    configureSoundHotkeys(event.sender, config),
  )
  ipcMain.handle(IPC.soundHotkeysRecord, (event) => recordSoundHotkey(event.sender))
  ipcMain.handle(IPC.soundHotkeysCancelRecord, () => cancelSoundHotkeyRecording())

  ipcMain.handle(IPC.updateGetStatus, () => getUpdateStatus())
  ipcMain.handle(IPC.updateApply, (_e, resume: unknown) => applyUpdate(resume))
  ipcMain.handle(IPC.updateCheck, () => checkForUpdates())
}

function onReady() {
  app.setAppUserModelId(APP_ID)
  adoptShortcuts()
  void registerToastIdentity(icon)
  setupNotifications({ getWindow: () => mainWindow, showWindow: showMainWindow, icon })
  configureSession()
  registerIpc()
  applyLoginItem(getSettings().openAtLogin)
  cleanupHotBundles()
  createWindow()
  tray.create()
  setupAutoUpdates({
    getWindow: () => mainWindow,
    loadRenderer: (entry) => {
      if (mainWindow) loadRenderer(mainWindow, entry)
    },
  })
  screen.on('display-metrics-changed', () => tray.refreshIcon())
}

// With the tray the window is only hidden, so this fires only when it was
// really closed (tray disabled, or quitting).
app.on('window-all-closed', () => {
  stopAppAudio()
  app.quit()
})

app.on('before-quit', () => {
  isQuitting = true
  stopAppAudio()
})

app.on('will-quit', () => {
  stopInput()
  stopElevatedInput()
  tray.destroy()
})
