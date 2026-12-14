import type { ChatEnvelope } from '@share/shared/chat'
import { and, eq, inArray, lte, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { channelMentions, users } from '@/db/schema'
import { mentionTargets, mentionTexts } from './mention-targets'

type Stored = ChatEnvelope & { seq: number }

/**
 * Stores who the new messages of a Portal channel mention, among `viewerIds`
 * (who can see the channel); returns them by seq. Edits don't add mentions.
 */
export async function recordMentions(
  db: Db,
  channelId: string,
  authorId: string,
  stored: Stored[],
  viewerIds: string[],
  allowHere: boolean,
): Promise<Record<number, string[]>> {
  const texts = mentionTexts(stored)
  if (!texts.length || !viewerIds.length) return {}
  const viewers = await db
    .select({ id: users.id, nickname: users.nickname })
    .from(users)
    .where(inArray(users.id, viewerIds))
  const mentioned = mentionTargets(texts, viewers, authorId, allowHere)
  const rows = Object.entries(mentioned).flatMap(([seq, ids]) =>
    ids.map((userId) => ({ userId, channelId, seq: Number(seq) })),
  )
  if (rows.length) await db.insert(channelMentions).values(rows).onConflictDoNothing()
  return mentioned
}

/** The seqs of a person's unread mentions in these Portais' channels, by channel id. */
export async function unreadMentions(
  db: Db,
  userId: string,
  portalIds: string[],
): Promise<Record<string, number[]>> {
  if (!portalIds.length) return {}
  const rows = await db.execute<{ channel_id: string; seq: string | number }>(sql`
    select m.channel_id, m.seq
    from channel_mentions m
    join channels c on c.id = m.channel_id
    left join channel_reads r on r.user_id = m.user_id and r.channel_id = m.channel_id
    where m.user_id = ${userId}::uuid
      and c.portal_id in (${sql.join(
        portalIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      and m.seq > coalesce(r.last_seq, 0)
    order by m.seq
    limit 2000
  `)
  const out: Record<string, number[]> = {}
  for (const r of rows.rows) (out[r.channel_id] ??= []).push(Number(r.seq))
  return out
}

/** All of a person's mentions in a channel (a voice channel's chat was read). */
export async function dropAllMentions(db: Db, userId: string, channelId: string) {
  await db
    .delete(channelMentions)
    .where(and(eq(channelMentions.userId, userId), eq(channelMentions.channelId, channelId)))
}

/** Read mentions are no longer needed. */
export async function dropReadMentions(db: Db, userId: string, channelId: string, seq: number) {
  await db
    .delete(channelMentions)
    .where(
      and(
        eq(channelMentions.userId, userId),
        eq(channelMentions.channelId, channelId),
        lte(channelMentions.seq, seq),
      ),
    )
}
