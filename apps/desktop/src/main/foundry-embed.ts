import { session, shell, type BrowserWindow, type Session, type WebContents } from 'electron'

/**
 * Foundry VTT inside the mesa: the renderer shows the Mestre's Foundry server
 * in a `<webview>`. Only that use is allowed: a guest must live in a Foundry
 * partition (`persist:foundry-<user id>`, so each Share account keeps its own
 * Foundry logins), load a plain http(s) page and run without Node, preload or
 * device access. Voice and video stay with Share.
 */

const PARTITION = /^persist:foundry-[a-z0-9-]{1,64}$/
const WEB_URL = /^https?:\/\//i

/** Sign-in pages a Foundry host may open in a popup (The Forge, Discord, Google, Patreon). */
const AUTH_HOSTS = [
  'forge-vtt.com',
  'discord.com',
  'accounts.google.com',
  'patreon.com',
  'www.patreon.com',
]
const isAuthHost = (hostname: string) =>
  AUTH_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`))

/** What a Foundry page may ask for: fullscreen and copying to the clipboard. */
const GUEST_PERMISSIONS = new Set(['fullscreen', 'clipboard-sanitized-write'])

const configured = new WeakSet<Session>()

function configureGuestSession(ses: Session) {
  if (configured.has(ses)) return
  configured.add(ses)
  ses.setPermissionRequestHandler((_wc, permission, callback) =>
    callback(GUEST_PERMISSIONS.has(permission)),
  )
  ses.setPermissionCheckHandler((_wc, permission) => GUEST_PERMISSIONS.has(permission))
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

function guardGuest(guest: WebContents) {
  configureGuestSession(guest.session)
  // Popups: Foundry's own pop-out windows and sign-in pages stay in the app
  // (same session, so the login sticks); any other link opens in the browser.
  guest.setWindowOpenHandler(({ url }) => {
    if (!WEB_URL.test(url)) return { action: 'deny' }
    const target = hostOf(url)
    const current = hostOf(guest.getURL())
    if (target && (target === current || isAuthHost(target))) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 980,
          height: 760,
          autoHideMenuBar: true,
          backgroundColor: '#14100c',
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      }
    }
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  guest.on('will-navigate', (event, url) => {
    if (!WEB_URL.test(url)) event.preventDefault()
  })
}

/** Lets `win`'s renderer embed Foundry, and nothing else, in `<webview>` tags. */
export function allowFoundryEmbeds(win: BrowserWindow) {
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    if (!PARTITION.test(params.partition ?? '') || !WEB_URL.test(params.src ?? '')) {
      event.preventDefault()
      return
    }
    delete webPreferences.preload
    webPreferences.nodeIntegration = false
    webPreferences.nodeIntegrationInSubFrames = false
    webPreferences.contextIsolation = true
    webPreferences.sandbox = true
    webPreferences.webSecurity = true
    webPreferences.allowRunningInsecureContent = false
    webPreferences.spellcheck = false
    configureGuestSession(session.fromPartition(params.partition!))
  })
  win.webContents.on('did-attach-webview', (_event, guest) => guardGuest(guest))
}
