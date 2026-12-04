import { useRemoteParticipants } from '@livekit/components-react'
import { has, P } from '@share/shared/permissions'
import { useMemo } from 'react'
import { displayName } from '@/room/media-tile'
import type { CallMentions } from '@/room/use-chat'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { useNameColors } from './permissions'

/**
 * Mentions in a voice channel's chat. The chat lives in the call, so the
 * composer offers the people in it (and `@here`, everyone in the call, for
 * those who may use it); any member's nickname is highlighted. Null outside a
 * Portal voice channel (a Sussurro call).
 */
export function useCallMentions(
  portalId: string | null,
  channelId: string | null,
): CallMentions | null {
  const remotes = useRemoteParticipants()
  const members = usePortals((s) => (portalId ? s.members[portalId] : undefined))
  const bits = usePortals(
    (s) =>
      s.portals.find((p) => p.id === portalId)?.channels.find((c) => c.id === channelId)
        ?.permissions,
  )
  const myName = useAuth((s) => s.profile?.nickname ?? '')
  const nameColor = useNameColors(portalId)

  return useMemo(() => {
    if (!portalId || !channelId) return null
    const byId = new Map(members?.map((m) => [m.userId, m]))
    const inCall = remotes.map((p) => {
      const member = byId.get(p.identity)
      return {
        id: p.identity,
        nickname: member?.nickname ?? displayName(p),
        avatarUrl: member?.avatarUrl ?? null,
      }
    })
    return {
      mentionable: [
        ...new Set([...(members?.map((m) => m.nickname) ?? []), ...inCall.map((p) => p.nickname)]),
      ],
      mentionPeople: inCall,
      myName,
      canMentionHere: bits === undefined || has(bits, P.MENTION_HERE),
      nameColor,
    }
  }, [portalId, channelId, remotes, members, myName, bits, nameColor])
}
