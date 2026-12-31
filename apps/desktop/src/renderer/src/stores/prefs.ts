import type { Hotkey, PttBinding } from '@shared/ipc'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { CardPosition } from '@/music/card-position'
import { updatePeerAudio, type PeerAudio, type PeerAudioMap } from './peer-audio'

export type ScreenQuality = 'motion' | 'detail'
export type PreferredCodec = 'h264' | 'vp9' | 'vp8' | 'av1'

export interface RecentRoom {
  id: string
  lastJoinedAt: number
  /** Custom room name, when it has one. */
  name?: string | null
  /** Created on this computer (shows under "Criadas por você"). */
  createdByMe?: boolean
  private?: boolean
  /** Access key for a private room, when the user chose to be remembered. */
  roomKey?: string | null
  /** Lets the creator manage the room's password. */
  ownerKey?: string | null
}

export type RecentRoomInfo = Partial<Omit<RecentRoom, 'id' | 'lastJoinedAt'>>

/** How the app gets the user's attention. Per user: applies to every room. */
export interface NotificationPrefs {
  /** New chat messages. */
  messages: boolean
  /** Replies to the user's own messages (own wording and sound). */
  replies: boolean
  /** Reactions to the user's own messages (never to other people's). */
  reactions: boolean
  /** People joining and leaving the room. */
  joinLeave: boolean
  /** Windows notifications while the app is in the background (tray, minimized, unfocused). */
  desktop: boolean
  sounds: boolean
  /** 0–1 */
  volume: number
}

export const DEFAULT_NOTIFICATIONS: NotificationPrefs = {
  messages: true,
  replies: true,
  reactions: true,
  joinLeave: true,
  desktop: true,
  sounds: true,
  volume: 0.6,
}

/** - `ai`: DeepFilterNet3 (WebAssembly, in the app). - `basic`: Chromium's own. */
export type NoiseSuppression = 'ai' | 'basic' | 'off'
export type InputMode = 'voice' | 'ptt'

/** Microphone and speakers. Per user: applies to every room. */
export interface AudioPrefs {
  noiseSuppression: NoiseSuppression
  /**
   * DeepFilterNet leaves frames alone when it estimates their SNR above this,
   * dB (10–35): speech in a quiet room keeps all its tone, and only frames
   * with real noise get filtered. 35 filters everything.
   */
  cleanSpeechDb: number
  echoCancellation: boolean
  /** Chromium's automatic gain control on the capture (never with `ai`). */
  autoGainControl: boolean
  /** Gain applied to the microphone, 0–2 (100% = 1). */
  inputVolume: number
  /** Volume of everyone's voices and shared-screen audio, 0–1. */
  outputVolume: number
  inputMode: InputMode
  /** Voice activity: pick the threshold from the background noise. */
  autoSensitivity: boolean
  /** Voice activity threshold in dBFS (-100..0), when not automatic. */
  sensitivityDb: number
  pttBinding: PttBinding | null
  /** How long the mic stays open after the push-to-talk key is released. */
  pttReleaseMs: number
}

export const DEFAULT_AUDIO: AudioPrefs = {
  noiseSuppression: 'ai',
  cleanSpeechDb: 20,
  echoCancellation: true,
  autoGainControl: true,
  inputVolume: 1,
  outputVolume: 1,
  inputMode: 'voice',
  autoSensitivity: true,
  sensitivityDb: -50,
  pttBinding: null,
  pttReleaseMs: 200,
}

/** Dice rolled on screen at the mesas (like Foundry's Dice So Nice). */
export interface DicePrefs {
  /** 3D dice roll on screen when someone rolls at the mesa. */
  animate: boolean
  /** How loud (0 to 1) at each mesa, by channel id. */
  volumes: Record<string, number>
  /** For the mesas without a volume of their own: what was set for all of them before. */
  sound: boolean
  volume: number
}

export const DEFAULT_DICE: DicePrefs = { animate: true, volumes: {}, sound: true, volume: 0.6 }

/** How loud the dice are at a mesa on this computer, 0 to 1. */
export const diceVolume = (dice: DicePrefs, channelId: string): number =>
  dice.volumes[channelId] ?? (dice.sound ? dice.volume : 0)

/** The painel de sons on this computer. */
export interface SoundboardPrefs {
  /** Hear the sounds people play (off: nobody's, your own included). */
  enabled: boolean
  /** 0 to 1. */
  volume: number
  /** Global shortcut of each sound, by sound id (a Portal's or a default `share:` one). */
  hotkeys: Record<string, SoundHotkey>
}

/** A sound's shortcut, with what the settings list needs to show it without loading its Portal. */
export interface SoundHotkey {
  hotkey: Hotkey
  /** Null for a default sound, which plays in any Portal. */
  portalId: string | null
  name: string
  emoji: string | null
}

export const DEFAULT_SOUNDBOARD: SoundboardPrefs = { enabled: true, volume: 0.6, hotkeys: {} }

interface PrefsState {
  /** Random per-install id used as the LiveKit identity. */
  identity: string
  name: string
  recentRooms: RecentRoom[]
  cameraId: string | null
  micId: string | null
  speakerId: string | null
  joinWithCamera: boolean
  /** The microphone as the user last left it (on or off): the next call starts that way. */
  joinWithMic: boolean
  /**
   * Deafened (the headphone button): hears nobody and the mic is off. Saved,
   * so the app comes back deafened, like Discord.
   */
  deafened: boolean
  /** Whether the mic was on when deafening, so undeafening restores it. */
  micBeforeDeafen: boolean
  screenQuality: ScreenQuality
  shareAudio: boolean
  videoCodec: PreferredCodec
  showStats: boolean
  showOwnScreen: boolean
  /** The call's stage leaves out people whose camera is off. */
  hideNoCamera: boolean
  /** Width of the call's chat panel, in px (dragged by its left edge). */
  chatWidth: number
  notifications: NotificationPrefs
  /** Music and watch party volume on this computer, 0–1. */
  musicVolume: number
  /** Music muted on this computer only (it keeps playing for everyone else). */
  musicMuted: boolean
  /** Where the user dragged the corner watch party; null: the bottom-right corner. */
  watchPip: CardPosition | null
  /** The same for the audio-only music card. */
  musicCard: CardPosition | null
  dice: DicePrefs
  soundboard: SoundboardPrefs
  audio: AudioPrefs
  /** Each person's volume and mute, for this computer only. */
  peerAudio: PeerAudioMap
  /**
   * The volume and mute of each person's shared screen audio (0–1), for this
   * computer only: their next screen share starts where it was left.
   */
  screenAudio: PeerAudioMap
  set: (
    partial: Partial<
      Omit<
        PrefsState,
        | 'set'
        | 'addRecentRoom'
        | 'removeRecentRoom'
        | 'nameRecentRoom'
        | 'updateRecentRoom'
        | 'setNotifications'
        | 'setAudio'
        | 'setPeerAudio'
        | 'setScreenAudio'
        | 'setSoundboard'
      >
    >,
  ) => void
  /** Moves the room to the top; fields left undefined keep what was known. */
  addRecentRoom: (id: string, info?: RecentRoomInfo) => void
  nameRecentRoom: (id: string, name: string | null) => void
  /** Updates a known room without moving it. */
  updateRecentRoom: (id: string, info: RecentRoomInfo) => void
  removeRecentRoom: (id: string) => void
  setNotifications: (partial: Partial<NotificationPrefs>) => void
  setAudio: (partial: Partial<AudioPrefs>) => void
  setDice: (partial: Partial<DicePrefs>) => void
  setSoundboard: (partial: Partial<SoundboardPrefs>) => void
  setPeerAudio: (identity: string, patch: Partial<PeerAudio>) => void
  setScreenAudio: (identity: string, patch: Partial<PeerAudio>) => void
}

const MAX_RECENT = 40

export const CLEAN_SPEECH_MIN_DB = 10
export const CLEAN_SPEECH_MAX_DB = 35

export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      identity: crypto.randomUUID(),
      name: '',
      recentRooms: [],
      cameraId: null,
      micId: null,
      speakerId: null,
      joinWithCamera: false,
      joinWithMic: false,
      deafened: false,
      micBeforeDeafen: false,
      screenQuality: 'motion',
      shareAudio: true,
      videoCodec: 'h264',
      showStats: false,
      showOwnScreen: true,
      hideNoCamera: false,
      chatWidth: 420,
      notifications: DEFAULT_NOTIFICATIONS,
      musicVolume: 0.7,
      musicMuted: false,
      watchPip: null,
      musicCard: null,
      dice: DEFAULT_DICE,
      soundboard: DEFAULT_SOUNDBOARD,
      audio: DEFAULT_AUDIO,
      peerAudio: {},
      screenAudio: {},
      set: (partial) => set(partial),
      setAudio: (partial) => set((s) => ({ audio: { ...s.audio, ...partial } })),
      setDice: (partial) => set((s) => ({ dice: { ...s.dice, ...partial } })),
      setSoundboard: (partial) => set((s) => ({ soundboard: { ...s.soundboard, ...partial } })),
      setPeerAudio: (identity, patch) =>
        set((s) => ({ peerAudio: updatePeerAudio(s.peerAudio, identity, patch) })),
      setScreenAudio: (identity, patch) =>
        set((s) => ({ screenAudio: updatePeerAudio(s.screenAudio, identity, patch) })),
      setNotifications: (partial) =>
        set((s) => ({ notifications: { ...s.notifications, ...partial } })),
      addRecentRoom: (id, info = {}) =>
        set((s) => {
          const known = s.recentRooms.find((r) => r.id === id)
          const defined = Object.fromEntries(
            Object.entries(info).filter(([, v]) => v !== undefined),
          ) as RecentRoomInfo
          return {
            recentRooms: [
              { ...known, ...defined, id, lastJoinedAt: Date.now() },
              ...s.recentRooms.filter((r) => r.id !== id),
            ].slice(0, MAX_RECENT),
          }
        }),
      updateRecentRoom: (id, info) =>
        set((s) => {
          const defined = Object.fromEntries(
            Object.entries(info).filter(([, v]) => v !== undefined),
          ) as RecentRoomInfo
          return {
            recentRooms: s.recentRooms.map((r) => (r.id === id ? { ...r, ...defined } : r)),
          }
        }),
      nameRecentRoom: (id, name) =>
        set((s) => ({
          recentRooms: s.recentRooms.map((r) => (r.id === id ? { ...r, name } : r)),
        })),
      removeRecentRoom: (id) =>
        set((s) => ({ recentRooms: s.recentRooms.filter((r) => r.id !== id) })),
    }),
    {
      name: 'share-prefs',
      version: 3,
      storage: createJSONStorage(() => localStorage),
      // v3: the suppression strength setting is gone (fixed at 20 dB in the
      // mic chain): drop it from saved prefs. Without a migrate function,
      // older saved prefs would be thrown away.
      migrate: (persisted) => {
        const saved = (persisted ?? {}) as Partial<PrefsState>
        if (saved.audio) {
          const { noiseStrengthDb: _dropped, ...audio } = saved.audio as AudioPrefs & {
            noiseStrengthDb?: number
          }
          saved.audio = audio
        }
        return saved as PrefsState
      },
      // Saved prefs from older versions lack newer options: fill in defaults.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<PrefsState>
        return {
          ...current,
          ...saved,
          audio: { ...DEFAULT_AUDIO, ...saved.audio },
          dice: { ...DEFAULT_DICE, ...saved.dice },
          soundboard: { ...DEFAULT_SOUNDBOARD, ...saved.soundboard },
          notifications: {
            ...DEFAULT_NOTIFICATIONS,
            ...saved.notifications,
            // Pre-release builds stored a choice ('all' | 'mine' | 'off').
            reactions:
              typeof saved.notifications?.reactions === 'boolean'
                ? saved.notifications.reactions
                : saved.notifications?.reactions !== 'off',
          },
        }
      },
    },
  ),
)
