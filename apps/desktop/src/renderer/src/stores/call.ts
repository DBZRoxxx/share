import type { PortalChannel } from '@share/shared/portal'
import type { ResumeState } from '@shared/ipc'
import type { Room } from 'livekit-client'
import { create } from 'zustand'
import { playSelfPresence } from '@/lib/sounds'
import type { ScreenShareController } from '@/room/screen-share'

/** The voice channel or Sussurro call the user is in (or joining). */
export interface CallTarget {
  kind: 'portal' | 'dm'
  /** Null for a Sussurro call. */
  portalId: string | null
  channelId: string
  /** LiveKit room of the channel. */
  roomId: string
  /** The voice channel, or the other person in a Sussurro. */
  name: string
  /** Where it happens: the Portal's name, or "Sussurro". */
  place: string
  /** The other person of a Sussurro call. */
  peerId?: string
  /** A Portal call in a mesa (its own screen) rather than a voice channel. */
  channelKind?: 'voice' | 'table'
  /** A channel the user does not see otherwise: someone moved them here for this call. */
  guest?: PortalChannel
}

export type CallStatus =
  | { state: 'idle' }
  | { state: 'connecting' }
  | {
      state: 'connected'
      room: Room
      controller: ScreenShareController
      /** Music to carry on with if nobody in the room has it. */
      musicSeed: unknown
    }
  | { state: 'error'; message: string }
  | { state: 'disconnected'; message: string }

/** How long the channel just left hides the user while the server catches up. */
const LEFT_HIDE_MS = 15_000
let leftTimer: ReturnType<typeof setTimeout> | null = null

interface CallState {
  target: CallTarget | null
  /**
   * The channel the user just left. The server's list still has them for a
   * moment; the sidebar hides them there right away.
   */
  left: string | null
  /** State to restore on the first connection (coming back from an update). */
  resume: ResumeState | null
  /** Bumped by "Tentar de novo" to reconnect to the same channel. */
  attempt: number
  status: CallStatus
  reconnecting: boolean
  join: (target: CallTarget, opts?: { resume?: ResumeState }) => void
  leave: () => void
  retry: () => void
}

/**
 * One voice call at a time, owned by the app rather than a screen: it keeps
 * going while the user reads text channels or opens another Portal.
 * call/call-host.tsx turns `target` into a LiveKit connection.
 */
export const useCall = create<CallState>()((set, get) => ({
  target: null,
  left: null,
  resume: null,
  attempt: 0,
  status: { state: 'idle' },
  reconnecting: false,
  join: (target, opts) => {
    if (get().target?.channelId === target.channelId && get().status.state !== 'error') return
    set({
      target,
      left: null,
      resume: opts?.resume ?? null,
      status: { state: 'connecting' },
      reconnecting: false,
    })
  },
  leave: () => {
    const from = get().target
    if (!from) return
    // Like Discord: the user hears themselves leave, at once.
    if (get().status.state === 'connected') playSelfPresence(false)
    if (leftTimer) clearTimeout(leftTimer)
    leftTimer = setTimeout(() => {
      if (get().left === from.channelId) set({ left: null })
    }, LEFT_HIDE_MS)
    set({
      target: null,
      left: from.channelId,
      resume: null,
      status: { state: 'idle' },
      reconnecting: false,
    })
  },
  retry: () => set((s) => ({ attempt: s.attempt + 1, status: { state: 'connecting' } })),
}))

/** The connected room, if the user is in a voice channel. */
export const useCallRoom = () =>
  useCall((s) => (s.status.state === 'connected' ? s.status.room : null))
