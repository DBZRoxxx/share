/** Types shared by the main process, the preload bridge and the renderer. */

export type CaptureSourceKind = 'screen' | 'window'

export interface CaptureSource {
  id: string
  name: string
  kind: CaptureSourceKind
  /** PNG data URL of the source preview. */
  thumbnail: string
  /** PNG data URL of the window's app icon, if any. */
  appIcon: string | null
}

/**
 * How the audio of a screen share is captured.
 * - `app`: native per-process loopback (only the shared window's app, or the
 *   whole PC minus Share itself when sharing a screen). No echo.
 * - `system`: Chromium's plain system loopback. Captures everything that plays
 *   on the PC, including other people's voices from the call (echo).
 * - `none`: video only.
 */
export type ShareAudioMode = 'app' | 'system' | 'none'

export interface AudioSupport {
  /** Native per-process loopback is available (Windows build ≥ 20348). */
  appAudio: boolean
}

export type AppAudioTarget =
  { kind: 'process'; pid: number; appName: string | null } | { kind: 'system-except-self' }

export type StartAppAudioResult =
  | { ok: true; target: AppAudioTarget; sampleRate: number; channels: number }
  | { ok: false; error: string }

/** Message posted to the renderer's main world carrying the PCM MessagePort. */
export const AUDIO_PORT_MESSAGE = 'share:app-audio-port'

/**
 * - `hot`: only the interface changed; applied by reloading the window (no restart).
 * - `full`: the app itself changed; applied by restarting into the new installer.
 */
export type UpdateKind = 'hot' | 'full'

export type UpdateStatus =
  | { state: 'idle' }
  /** Looking for a new version (only reported for checks the user started). */
  | { state: 'checking' }
  | { state: 'downloading'; kind: UpdateKind; version: string; percent: number | null }
  | { state: 'ready'; kind: UpdateKind; version: string }
  | { state: 'applying'; kind: UpdateKind }
  | { state: 'error'; message: string }

/** Outcome of a check the user asked for ("Verificar atualizações"). */
export type UpdateCheckResult =
  | { outcome: 'available'; version: string }
  | { outcome: 'up-to-date'; version: string }
  /** Development builds don't update. */
  | { outcome: 'unsupported' }
  | { outcome: 'error'; message: string }

/**
 * What the renderer needs to put the user back where they were after an
 * update reloads or restarts the app. Opaque to the main process.
 */
export interface ResumeState {
  roomId: string
  /** The Portal voice channel of that room (v0.7+). */
  portalId?: string
  channelId?: string
  camera: boolean
  mic: boolean
  screen: {
    sourceId: string
    sourceKind: CaptureSourceKind
    sourceName: string
    quality: 'motion' | 'detail'
    audio: ShareAudioMode
  } | null
  layout: 'grid' | 'spotlight'
  spotlightKey: string | null
  /** Chat messages (shape of @share/shared ChatMessage). */
  chat: unknown[]
  /** Access key of a private room entered without "remember" (v0.5.2+). */
  roomKey?: string | null
  /** What the room was playing (renderer's MusicSnapshot), to carry on if alone. */
  music?: unknown
}

/** Settings owned by the main process (they apply before the renderer loads). */
export interface MainSettings {
  /** Closing the window hides it to the notification area instead of quitting. */
  closeToTray: boolean
  /** Starts with Windows, hidden in the notification area (installed app only). */
  openAtLogin: boolean
  /** The one-time "still running" balloon was shown. */
  trayHintShown: boolean
  /**
   * Push-to-talk and the sound shortcuts also work in games run as
   * administrator (Windows hides input from normal apps while they have
   * focus), through a keyboard helper set up once, as administrator. On by
   * default: the first time the window opens, Share offers the setup.
   */
  adminGames: boolean
}

/**
 * The keyboard helper for games run as administrator:
 * - `off`: not in use (the setting is off, or nothing needs the keyboard now).
 * - `not-installed`: the one-time setup wasn't done (or was undone).
 * - `starting`: Share asked Windows to start it.
 * - `running`: the keyboard goes through the helper.
 * - `failed`: it didn't start or stopped; Share's own hook is used.
 * - `outdated`: this Share needs a newer helper (the setup runs again).
 */
export type ElevatedInputStatus =
  'off' | 'not-installed' | 'starting' | 'running' | 'failed' | 'outdated'

/** Outcome of the one-time setup: `declined` when Windows' confirmation was refused. */
export type AdminGamesSetupResult = 'ok' | 'declined' | 'failed'

/** Push-to-talk key or mouse button, as seen by the global input hook. */
export interface PttBinding {
  kind: 'key' | 'mouse'
  /** uiohook keycode, or mouse button number (3 = middle, 4/5 = side buttons). */
  code: number
  /** What to show the user, e.g. "V", "Mouse 4". */
  label: string
}

export interface PttConfig {
  /** Listen for the binding (push-to-talk on and the user in a room). */
  active: boolean
  binding: PttBinding | null
}

/** A key or mouse button with the modifiers held, as seen by the global input hook. */
export interface Hotkey {
  kind: 'key' | 'mouse'
  /** uiohook keycode, or mouse button number (3 = middle, 4/5 = side buttons). */
  code: number
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  /** What to show the user, e.g. "Ctrl+Alt+1", "F9", "Mouse 4". */
  label: string
}

export interface SoundHotkeysConfig {
  /** Listen for the bindings (the user is in a Portal voice call). */
  active: boolean
  /** `id` is the sound's id; it comes back through `onFire`. */
  bindings: { id: string; hotkey: Hotkey }[]
}

export type HotkeyRecordResult =
  | { status: 'ok'; hotkey: Hotkey }
  /** Esc, the timeout, or another recording started. */
  | { status: 'cancelled' }
  /** A key that needs a modifier (a letter, a digit…) was pressed alone. */
  | { status: 'rejected'; label: string }

export interface AppInfo {
  /** Version the user is running (includes an applied interface update). */
  version: string
  /** Version of the installed app (main process, preload, Electron). */
  shellVersion: string
  isPackaged: boolean
  /** Separate dev profile number when running a second instance for testing. */
  profile: string | null
  /** Whether "open with Windows" can be set (only the real installed app registers itself). */
  canOpenAtLogin: boolean
}

/** A Windows notification the renderer asks for. */
export interface NativeNotification {
  /** Comes back through `onClick` when the notification is clicked. */
  id: string
  title: string
  body: string
  /** PNG data URL (e.g. a person's avatar); the app icon otherwise. */
  icon?: string
}

export type ShowNotificationResult = { ok: true } | { ok: false; error: string }

/** What the Windows settings say about the app's notifications. */
export interface NotificationDiagnosis {
  supported: boolean
  /** "Notifications" is off for every app. */
  globalOff: boolean
  /** Notifications are off for Share. */
  appOff: boolean
}

export interface ShareApi {
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
    /** Brings the main window back (e.g. from the notification area). */
    show(): Promise<void>
    /** Tells the main process which room the user is in (tray menu/tooltip). */
    setRoom(roomId: string | null, name?: string | null): Promise<void>
    /**
     * The red count on the taskbar icon (mentions and Sussurro messages not
     * seen yet): `image` is the badge as a PNG data URL, null with 0 (no badge).
     */
    setBadge(count: number, image: string | null): Promise<void>
    /** Called once the interface has mounted; guards against a broken update. */
    rendererReady(): Promise<void>
    /** Returns (and clears) the state saved before an update reloaded the app. */
    consumeResume(): Promise<ResumeState | null>
    /** "Sair da sala" was clicked in the tray menu. */
    onLeaveRoomRequest(callback: () => void): () => void
  }
  notifications: {
    /** Shows a Windows notification; resolves with whether Windows accepted it. */
    show(notification: NativeNotification): Promise<ShowNotificationResult>
    /** A notification was clicked (the main window is already brought back). */
    onClick(callback: (id: string) => void): () => void
    diagnose(): Promise<NotificationDiagnosis>
    /** Opens Windows' notification settings. */
    openSettings(): Promise<void>
  }
  settings: {
    get(): Promise<MainSettings>
    set(partial: Partial<MainSettings>): Promise<MainSettings>
  }
  capture: {
    getSources(): Promise<CaptureSource[]>
    /** Picks the source the next getDisplayMedia() call will receive. */
    select(sourceId: string, systemAudio: boolean): Promise<void>
    audioSupport(): Promise<AudioSupport>
    /** Starts native app-audio capture; PCM arrives via a MessagePort (see AUDIO_PORT_MESSAGE). */
    startAppAudio(sourceId: string): Promise<StartAppAudioResult>
    stopAppAudio(): Promise<void>
  }
  ptt: {
    /** Starts or stops listening for the push-to-talk binding, globally. */
    configure(config: PttConfig): Promise<void>
    /** The binding was pressed (true) or released (false). */
    onState(callback: (pressed: boolean) => void): () => void
    /** Resolves with the next key or mouse button pressed (null: cancelled, Esc or timeout). */
    record(): Promise<PttBinding | null>
    cancelRecord(): Promise<void>
  }
  input: {
    elevatedStatus(): Promise<ElevatedInputStatus>
    onElevatedStatus(callback: (status: ElevatedInputStatus) => void): () => void
    /**
     * Sets up the keyboard helper for games run as administrator (Windows
     * asks once). Turns `adminGames` on when done, off when refused.
     */
    setup(): Promise<AdminGamesSetupResult>
    /** The window opened and the setup is due: explain it before Windows asks. */
    onSetupPrompt(callback: () => void): () => void
  }
  soundHotkeys: {
    /** Starts or stops listening for the painel de sons shortcuts, globally. */
    configure(config: SoundHotkeysConfig): Promise<void>
    /** The shortcut of this sound id was pressed. */
    onFire(callback: (id: string) => void): () => void
    /** Resolves with the next shortcut pressed (a combination, or a key allowed alone). */
    record(): Promise<HotkeyRecordResult>
    cancelRecord(): Promise<void>
  }
  deepLink: {
    /** Returns (and clears) a room link the app was launched with. */
    consumePending(): Promise<string | null>
    onOpen(callback: (url: string) => void): () => void
  }
  updater: {
    getStatus(): Promise<UpdateStatus>
    onStatus(callback: (status: UpdateStatus) => void): () => void
    /** Looks for a new version right now. */
    check(): Promise<UpdateCheckResult>
    /** Applies the ready update; `resume` puts the user back in the room afterwards. */
    apply(resume: ResumeState | null): Promise<void>
  }
}

export const IPC = {
  appInfo: 'app:info',
  openExternal: 'app:open-external',
  getSources: 'capture:get-sources',
  selectSource: 'capture:select',
  audioSupport: 'capture:audio-support',
  startAppAudio: 'capture:start-app-audio',
  stopAppAudio: 'capture:stop-app-audio',
  appAudioPort: 'capture:app-audio-port',
  consumeDeepLink: 'deeplink:consume',
  deepLinkOpen: 'deeplink:open',
  showWindow: 'app:show',
  setRoom: 'app:set-room',
  setBadge: 'app:set-badge',
  rendererReady: 'app:renderer-ready',
  consumeResume: 'app:consume-resume',
  trayLeaveRoom: 'tray:leave-room',
  getSettings: 'settings:get',
  setSettings: 'settings:set',
  updateStatus: 'updater:status',
  updateGetStatus: 'updater:get-status',
  updateApply: 'updater:apply',
  updateCheck: 'updater:check',
  pttConfigure: 'ptt:configure',
  pttState: 'ptt:state',
  pttRecord: 'ptt:record',
  pttCancelRecord: 'ptt:cancel-record',
  inputElevatedStatus: 'input:elevated-status',
  inputElevatedStatusChanged: 'input:elevated-status-changed',
  inputSetup: 'input:setup',
  inputSetupPrompt: 'input:setup-prompt',
  soundHotkeysConfigure: 'sound-hotkeys:configure',
  soundHotkeyFired: 'sound-hotkeys:fire',
  soundHotkeysRecord: 'sound-hotkeys:record',
  soundHotkeysCancelRecord: 'sound-hotkeys:cancel-record',
  notificationShow: 'notifications:show',
  notificationClick: 'notifications:click',
  notificationDiagnose: 'notifications:diagnose',
  notificationSettings: 'notifications:open-settings',
} as const
