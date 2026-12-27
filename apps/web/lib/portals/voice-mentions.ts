import type { ChatEnvelope } from '@share/shared/chat'
import { has, NO_OVERRIDES, P } from '@share/shared/permissions'
import { eq } from 'drizzle-orm'
import { getDb } from '@/db'
import { channels } from '@/db/schema'
import { roomParticipants } from '@/lib/livekit'
import { publishUser } from '@/lib/realtime'
import { activeMemberships, channelPermsOf, overridesOf, viewersOf } from './classes'
import { mentionTexts, outsideCall } from './mention-targets'
import { recordMentions } from './mentions'
import { loadPortal } from './store'

type Stored = ChatEnvelope & { seq: number }

/**
 * Mentions by nickname in a Portal voice channel's chat (`/api/chat/<room>`),
 * for those who are not in the call: stored like a text channel's (by the seq
 * of the room's chat log), so they see it when they come back, and told now if
 * they are online. Rooms that are no Portal voice channel are left alone.
 */
export async function recordVoiceMentions(
  roomId: string,
  authorId: string,
  stored: Stored[],
): Promise<void> {
  if (!mentionTexts(stored).length) return
  const db = getDb()
  if (!db) return
  const [channel] = await db.select().from(channels).where(eq(channels.roomId, roomId)).limit(1)
  if (!channel || channel.kind !== 'voice' || !channel.portalId) return

  const [found, overrides] = await Promise.all([
    loadPortal(db, channel.portalId, authorId),
    overridesOf(db, [channel.id]).then((m) => m.get(channel.id) ?? NO_OVERRIDES),
  ])
  if (!found?.membership || found.membership.pending) return
  const { portal, authz, membership } = found
  if (!has(channelPermsOf(authz, membership, overrides), P.VIEW_CHANNELS)) return

  const [members, inCall] = await Promise.all([
    activeMemberships(db, portal.id, portal.ownerId, authz),
    roomParticipants([roomId])
      .then((rooms) => new Set((rooms.get(roomId) ?? []).map((p) => p.identity)))
      .catch(() => new Set<string>()),
  ])
  const viewerIds = outsideCall(
    viewersOf(authz, members, overrides).map((m) => m.userId),
    inCall,
  )
  // `@here` in a call's chat is everyone in the call: it reaches nobody outside.
  const mentioned = await recordMentions(db, channel.id, authorId, stored, viewerIds, false)

  const bySeq = new Map(stored.map((e) => [e.seq, e]))
  await Promise.all(
    Object.entries(mentioned).flatMap(([seq, ids]) => {
      const envelope = bySeq.get(Number(seq))
      if (!envelope) return []
      return ids.map((id) =>
        publishUser(id, {
          type: 'voice-mention',
          portalId: portal.id,
          channelId: channel.id,
          seq: Number(seq),
          envelope: { from: envelope.from, fromName: envelope.fromName, event: envelope.event },
        }),
      )
    }),
  )
}
