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
  /** The one-time "still running" balloon was shown. */
  trayHintShown: boolean
}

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

export interface AppInfo {
  /** Version the user is running (includes an applied interface update). */
  version: string
  /** Version of the installed app (main process, preload, Electron). */
  shellVersion: string
  isPackaged: boolean
  /** Separate dev profile number when running a second instance for testing. */
  profile: string | null
}

/** A world in the local Foundry VTT data folder. */
export interface FoundryWorld {
  id: string
  title: string
  system: string
  /** Last played, epoch ms (0 if never). */
  lastPlayed: number
}

/** Foundry VTT on this computer, for a mesa's Foundry address. */
export interface FoundryLocalStatus {
  /** The address points at this computer (so Share can start Foundry here). */
  local: boolean
  installed: boolean
  /** Something answers at the address. */
  running: boolean
  /** Worlds to start, most recently played first (only when local and installed). */
  worlds: FoundryWorld[]
}

/** A Foundry login remembered on this computer for one person at one mesa. */
export interface FoundryLogin {
  /** The Foundry server it was used on (only offered back to the same one). */
  origin: string
  username: string
  password: string
}

export interface ShareApi {
  /** Foundry VTT installed here (absent on app shells older than this feature). */
  foundry?: {
    status(url: string): Promise<FoundryLocalStatus>
    launch(url: string, worldId: string | null): Promise<{ ok: boolean; error?: string }>
    /** Logins by `<shareUserId>:<channelId>` (absent on older app shells). */
    login?: {
      get(key: string): Promise<FoundryLogin | null>
      set(key: string, login: FoundryLogin): Promise<void>
      forget(key: string): Promise<void>
    }
  }
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
    /** Brings the main window back (e.g. from the notification area). */
    show(): Promise<void>
    /** Tells the main process which room the user is in (tray menu/tooltip). */
    setRoom(roomId: string | null, name?: string | null): Promise<void>
    /** Called once the interface has mounted; guards against a broken update. */
    rendererReady(): Promise<void>
    /** Returns (and clears) the state saved before an update reloaded the app. */
    consumeResume(): Promise<ResumeState | null>
    /** "Sair da sala" was clicked in the tray menu. */
    onLeaveRoomRequest(callback: () => void): () => void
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
  foundryStatus: 'foundry:status',
  foundryLaunch: 'foundry:launch',
  foundryLoginGet: 'foundry:login-get',
  foundryLoginSet: 'foundry:login-set',
  foundryLoginForget: 'foundry:login-forget',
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
} as const
