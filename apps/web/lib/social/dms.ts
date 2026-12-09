import { createRoomId } from '@share/shared'
import { CHAT_ACTION_KINDS } from '@share/shared/chat'
import type { DmThread } from '@share/shared/social'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { channels, dmThreads } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { markPortalRooms } from '@/lib/portals/voice-rooms'
import { pair } from './friendship'
import { userSummaries } from './store'

/**
 * The caller's Sussurros, most recent activity first. One someone who isn't
 * the caller's amigo started is a request until the caller accepts it or
 * writes back; refused ones are left out, and so are requests with nothing in
 * them yet.
 */
export async function listDms(db: Db, me: string): Promise<DmThread[]> {
  const actionKinds = sql.join(
    CHAT_ACTION_KINDS.map((k) => sql`${k}`),
    sql`, `,
  )
  const rows = await db.execute<{
    channel_id: string
    room_id: string
    last_seq: string | number
    read_seq: string | number | null
    other: string
    last_at: string | Date | null
    my_state: 'accepted' | 'request' | 'ignored'
    their_state: 'accepted' | 'request' | 'ignored'
    friends: boolean
    i_wrote: boolean
    they_wrote: boolean
    unread: (string | number)[] | null
  }>(sql`
    -- The unread messages are looked up only for the threads listed (JSON is parsed for each).
    select l.*,
           array(
             select e.seq from channel_events e
             where e.channel_id = l.channel_id and e.seq > coalesce(l.read_seq, 0)
               and e.author_id is not null and e.author_id <> ${me}::uuid
               and (e.envelope::jsonb -> 'event' ->> 'kind') not in (${actionKinds})
             order by e.seq desc
             limit 100
           ) as unread
    from (
      select * from (
        select t.channel_id, c.room_id, c.last_seq,
               r.last_seq as read_seq,
               case when t.user_low = ${me}::uuid then t.user_high else t.user_low end as other,
               case when t.user_low = ${me}::uuid then t.low_state else t.high_state end as my_state,
               case when t.user_low = ${me}::uuid then t.high_state else t.low_state end as their_state,
               exists (
                 select 1 from friendships f
                 where f.user_low = t.user_low and f.user_high = t.user_high
                   and f.status = 'accepted'
               ) as friends,
               exists (
                 select 1 from channel_events e
                 where e.channel_id = t.channel_id and e.author_id = ${me}::uuid
               ) as i_wrote,
               exists (
                 select 1 from channel_events e
                 where e.channel_id = t.channel_id and e.author_id is not null
                   and e.author_id <> ${me}::uuid
               ) as they_wrote,
               (select max(e.created_at) from channel_events e where e.channel_id = t.channel_id) as last_at,
               t.created_at
        from dm_threads t
        join channels c on c.id = t.channel_id
        left join channel_reads r on r.channel_id = t.channel_id and r.user_id = ${me}::uuid
        where t.user_low = ${me}::uuid or t.user_high = ${me}::uuid
      ) d
      where d.friends or d.my_state = 'accepted' or d.i_wrote
         or (d.my_state = 'request' and d.last_seq > 0)
      order by d.last_at desc nulls last, d.created_at desc
      limit 100
    ) l
    order by l.last_at desc nulls last, l.created_at desc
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
        unread: (r.unread ?? []).map(Number).sort((a, b) => a - b),
        lastAt: r.last_at ? new Date(r.last_at).toISOString() : null,
        request: r.my_state === 'request' && !r.friends && !r.i_wrote,
        awaiting: r.their_state !== 'accepted' && !r.friends && !r.they_wrote && r.i_wrote,
      },
    ]
  })
}

/** Sets the caller's side of a Sussurro: accepting a request, or refusing it. */
export async function setDmState(
  db: Db,
  me: string,
  channelId: string,
  state: 'accepted' | 'ignored',
): Promise<boolean> {
  const [row] = await db
    .select({ userLow: dmThreads.userLow, userHigh: dmThreads.userHigh })
    .from(dmThreads)
    .where(eq(dmThreads.channelId, channelId))
    .limit(1)
  if (!row || (row.userLow !== me && row.userHigh !== me)) return false
  await db
    .update(dmThreads)
    .set(row.userLow === me ? { lowState: state } : { highState: state })
    .where(eq(dmThreads.channelId, channelId))
  return true
}

/**
 * The Sussurro of a pair, created the first time. Opening it is the caller's
 * choice, so their side is accepted; on a new one, the other side starts as a
 * request (it only shows as one if they aren't amigos). Callers check who may
 * whisper.
 */
export async function openDm(db: Db, me: string, other: string): Promise<string> {
  const { userLow, userHigh } = pair(me, other)
  const mine = me === userLow ? ('lowState' as const) : ('highState' as const)
  const find = async () =>
    (
      await db
        .select({ channelId: dmThreads.channelId })
        .from(dmThreads)
        .where(and(eq(dmThreads.userLow, userLow), eq(dmThreads.userHigh, userHigh)))
        .limit(1)
    )[0]?.channelId
  const accept = (channelId: string) =>
    db
      .update(dmThreads)
      .set({ [mine]: 'accepted' })
      .where(eq(dmThreads.channelId, channelId))
  const existing = await find()
  if (existing) {
    await accept(existing)
    return existing
  }

  const channelId = crypto.randomUUID()
  const roomId = createRoomId()
  // Like voice channels, the call room is only reachable through the channel.
  const redis = getRedis()
  if (redis) await markPortalRooms(redis, `dm:${channelId}`, [roomId])
  try {
    await db.batch([
      db.insert(channels).values({ id: channelId, kind: 'dm', name: 'sussurro', roomId }),
      db.insert(dmThreads).values({
        channelId,
        userLow,
        userHigh,
        lowState: mine === 'lowState' ? 'accepted' : 'request',
        highState: mine === 'highState' ? 'accepted' : 'request',
      }),
    ])
    return channelId
  } catch (error) {
    // Both opened it at the same moment: use the one that won.
    const won = await find()
    if (won) {
      await accept(won)
      return won
    }
    throw error
  }
}
