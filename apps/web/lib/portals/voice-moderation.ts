import { VOICE_MOVE_TTL_S } from '@share/shared/portal'
import type { Redis } from '@upstash/redis'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Db } from '@/db'
import { channels } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { liveRooms, removeFromRoom } from '@/lib/livekit'
import { publishPortal } from '@/lib/realtime'

/**
 * Being moved to a channel one may not enter is good for one join: the pass is
 * used up by the token it gets, and leaving the call ends the visit.
 */
const passKey = (channelId: string, userId: string) => `voice-pass:{${channelId}}:${userId}`

export async function grantVoicePass(redis: Redis, channelId: string, userId: string) {
  await redis.set(passKey(channelId, userId), '1', { ex: VOICE_MOVE_TTL_S })
}

export async function takeVoicePass(channelId: string, userId: string): Promise<boolean> {
  const redis = getRedis()
  if (!redis) return false
  return (await redis.getdel(passKey(channelId, userId))) !== null
}

/** Someone is no longer in the Portal: out of whatever call of it they are in. Best effort. */
export async function removeFromPortalVoice(
  db: Db,
  portalId: string,
  userId: string,
): Promise<void> {
  try {
    const rows = await db
      .select({ id: channels.id, roomId: channels.roomId })
      .from(channels)
      .where(and(eq(channels.portalId, portalId), isNotNull(channels.roomId)))
    const live = new Set(await liveRooms(rows.map((r) => r.roomId!)))
    await Promise.all(
      rows
        .filter((r) => live.has(r.roomId!))
        .map(async (r) => {
          if (await removeFromRoom(r.roomId!, userId)) {
            await publishPortal(portalId, { type: 'voice', channelId: r.id })
          }
        }),
    )
  } catch (error) {
    console.warn('could not remove from voice', error)
  }
}
