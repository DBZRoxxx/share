import type { ResumeState } from '@shared/ipc'
import type { Room } from 'livekit-client'
import { create } from 'zustand'
import type { ScreenShareController } from '@/room/screen-share'

/** The voice channel the user is in (or joining). */
export interface CallTarget {
  portalId: string
  channelId: string
  /** LiveKit room of the channel. */
  roomId: string
  name: string
  portalName: string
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

interface CallState {
  target: CallTarget | null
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
  resume: null,
  attempt: 0,
  status: { state: 'idle' },
  reconnecting: false,
  join: (target, opts) => {
    if (get().target?.channelId === target.channelId && get().status.state !== 'error') return
    set({
      target,
      resume: opts?.resume ?? null,
      status: { state: 'connecting' },
      reconnecting: false,
    })
  },
  leave: () => set({ target: null, resume: null, status: { state: 'idle' }, reconnecting: false }),
  retry: () => set((s) => ({ attempt: s.attempt + 1, status: { state: 'connecting' } })),
}))

/** The connected room, if the user is in a voice channel. */
export const useCallRoom = () =>
  useCall((s) => (s.status.state === 'connected' ? s.status.room : null))
