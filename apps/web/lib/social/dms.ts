import { createRoomId } from '@share/shared'
import type { DmThread } from '@share/shared/social'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { channels, dmThreads } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { markPortalRooms } from '@/lib/portals/voice-rooms'
import { pair } from './friendship'
import { userSummaries } from './store'

/** The caller's Sussurros, most recent activity first. */
export async function listDms(db: Db, me: string): Promise<DmThread[]> {
  const rows = await db.execute<{
    channel_id: string
    room_id: string
    last_seq: string | number
    read_seq: string | number | null
    other: string
    last_at: string | null
  }>(sql`
    select t.channel_id, c.room_id, c.last_seq,
           r.last_seq as read_seq,
           case when t.user_low = ${me}::uuid then t.user_high else t.user_low end as other,
           (select max(e.created_at) from channel_events e where e.channel_id = t.channel_id) as last_at
    from dm_threads t
    join channels c on c.id = t.channel_id
    left join channel_reads r on r.channel_id = t.channel_id and r.user_id = ${me}::uuid
    where t.user_low = ${me}::uuid or t.user_high = ${me}::uuid
    order by last_at desc nulls last, t.created_at desc
    limit 100
  `)
  const people = new Map(
    (await userSummaries(db, [...new Set(rows.rows.map((r) => r.other))])).map((u) => [u.id, u]),
  )
  return rows.rows.flatMap((r) => {
    const other = people.get(r.other)
    if (!other) return []
    return [
      {
        channelId: r.channel_id,
        roomId: r.room_id,
        other,
        lastSeq: Number(r.last_seq),
        readSeq: Number(r.read_seq ?? 0),
      },
    ]
  })
}

/** The Sussurro of a pair, created the first time. Callers check who may whisper. */
export async function openDm(db: Db, me: string, other: string): Promise<string> {
  const { userLow, userHigh } = pair(me, other)
  const find = async () =>
    (
      await db
        .select({ channelId: dmThreads.channelId })
        .from(dmThreads)
        .where(and(eq(dmThreads.userLow, userLow), eq(dmThreads.userHigh, userHigh)))
        .limit(1)
    )[0]?.channelId
  const existing = await find()
  if (existing) return existing

  const channelId = crypto.randomUUID()
  const roomId = createRoomId()
  // Like voice channels, the call room is only reachable through the channel.
  const redis = getRedis()
  if (redis) await markPortalRooms(redis, `dm:${channelId}`, [roomId])
  try {
    await db.batch([
      db.insert(channels).values({ id: channelId, kind: 'dm', name: 'sussurro', roomId }),
      db.insert(dmThreads).values({ channelId, userLow, userHigh }),
    ])
    return channelId
  } catch (error) {
    // Both opened it at the same moment: use the one that won.
    const won = await find()
    if (won) return won
    throw error
  }
}
