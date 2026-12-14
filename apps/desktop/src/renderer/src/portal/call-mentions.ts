import { useRemoteParticipants } from '@livekit/components-react'
import { has, P } from '@share/shared/permissions'
import { useEffect, useMemo } from 'react'
import { channelApi } from '@/lib/portal-api'
import type { MentionTarget } from '@/room/chat-context'
import { displayName } from '@/room/media-tile'
import { inBackground } from '@/room/notify'
import { useRoomUi } from '@/room/room-ui'
import type { CallMentions } from '@/room/use-chat'
import { useAuth } from '@/stores/auth'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { unreadMentions } from '@/stores/unseen-logic'
import { useNameColors } from './permissions'

/**
 * Mentions in a voice channel's chat. The composer offers every member of the
 * Portal, in the call or not (the server keeps the mention for those outside
 * it), and `@here` (everyone in the call) for those who may use it.
 * Null outside a Portal voice channel (a Sussurro call).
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
    const people: MentionTarget[] = (members ?? [])
      .filter((m) => !m.pending)
      .map((m) => ({ id: m.userId, nickname: m.nickname, avatarUrl: m.avatarUrl }))
    // Someone in the call the member list doesn't have yet (it loads after joining).
    const known = new Set(people.map((p) => p.id))
    for (const p of remotes) {
      if (!known.has(p.identity)) {
        people.push({ id: p.identity, nickname: displayName(p), avatarUrl: null })
      }
    }
    return {
      mentionable: [
        ...new Set([...(members?.map((m) => m.nickname) ?? []), ...people.map((p) => p.nickname)]),
      ],
      mentionPeople: people,
      myName,
      canMentionHere: bits === undefined || has(bits, P.MENTION_HERE),
      nameColor,
    }
  }, [portalId, channelId, remotes, members, myName, bits, nameColor])
}

/**
 * Mentions of the user in a voice channel's chat while they were outside the
 * call (kept by the server, shown on the channel): seeing the call's chat
 * clears them, here and on the server.
 */
export function useClearVoiceMentions(portalId: string | null, channelId: string | null) {
  const pending = usePortals((s) => {
    const portal = s.portals.find((p) => p.id === portalId)
    return portal && channelId ? unreadMentions(portal, channelId) : 0
  })
  const chatOpen = useRoomUi((s) => s.panel === 'chat')
  const viewing = useNav((s) => s.view.name === 'portal' && s.view.channelId === channelId)

  useEffect(() => {
    if (!channelId || !pending || !chatOpen || !viewing) return
    const clear = () => {
      if (inBackground()) return
      usePortals.getState().clearMentions(channelId)
      void channelApi.read(channelId, 0).catch(() => undefined)
    }
    clear()
    // Open but behind other windows: once the user comes back to it.
    window.addEventListener('focus', clear)
    return () => window.removeEventListener('focus', clear)
  }, [channelId, pending, chatOpen, viewing])
}
