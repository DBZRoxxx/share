import type { ParticipantAccountMeta } from '@share/shared'
import type { Room } from 'livekit-client'
import { useEffect } from 'react'
import { useAuth } from '@/stores/auth'

/**
 * Profile edits made while in a room (nickname, photo, status) reach the other
 * participants right away, without rejoining.
 */
export function useProfileSync(room: Room) {
  const profile = useAuth((s) => s.profile)

  useEffect(() => {
    if (!profile) return
    const local = room.localParticipant
    if (local.identity !== profile.id) return // joined before signing in (old session)
    if (local.name !== profile.nickname) {
      local
        .setName(profile.nickname)
        .catch((e: unknown) => console.warn('[room] setName failed', e))
    }
    const meta: ParticipantAccountMeta = {
      userId: profile.id,
      avatarUrl: profile.avatarUrl,
      status: profile.status,
    }
    const next = JSON.stringify(meta)
    if (local.metadata !== next) {
      local.setMetadata(next).catch((e: unknown) => console.warn('[room] setMetadata failed', e))
    }
  }, [room, profile])
}
