import { parseParticipantMeta } from '@share/shared'
import { ParticipantEvent, RoomEvent, type Participant, type Room } from 'livekit-client'
import { useEffect } from 'react'
import { create } from 'zustand'

/**
 * Profile photos by LiveKit identity. Accounts join with their photo in the
 * participant metadata (set by /api/token); every avatar in the app looks it
 * up here, so chat authors who left keep their photo too.
 */
interface AvatarsState {
  urls: Record<string, string>
  set: (identity: string, url: string | null) => void
}

export const useAvatars = create<AvatarsState>()((set) => ({
  urls: {},
  set: (identity, url) =>
    set((s) => {
      if ((s.urls[identity] ?? null) === url) return s
      const urls = { ...s.urls }
      if (url) urls[identity] = url
      else delete urls[identity]
      return { urls }
    }),
}))

export const useAvatarUrl = (identity: string) => useAvatars((s) => s.urls[identity] ?? null)

/** Keeps {@link useAvatars} in step with the participants of a room. */
export function useAvatarSync(room: Room) {
  useEffect(() => {
    const record = (p: Participant) => {
      const meta = parseParticipantMeta(p.metadata)
      useAvatars.getState().set(p.identity, meta?.avatarUrl ?? null)
    }
    record(room.localParticipant)
    room.remoteParticipants.forEach(record)
    const onMeta = (_: string | undefined, p: Participant) => record(p)
    const onLocalMeta = () => record(room.localParticipant)
    room.on(RoomEvent.ParticipantConnected, record)
    room.on(RoomEvent.ParticipantMetadataChanged, onMeta)
    room.localParticipant.on(ParticipantEvent.ParticipantMetadataChanged, onLocalMeta)
    return () => {
      room.off(RoomEvent.ParticipantConnected, record)
      room.off(RoomEvent.ParticipantMetadataChanged, onMeta)
      room.localParticipant.off(ParticipantEvent.ParticipantMetadataChanged, onLocalMeta)
    }
  }, [room])
}
