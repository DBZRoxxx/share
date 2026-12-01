import type { ChatEnvelope } from '@share/shared/chat'
import { findMentions } from '@share/shared/mentions'
import { and, eq, lte, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { channelMentions, portalMembers, users } from '@/db/schema'

type Stored = ChatEnvelope & { seq: number }

/** The text a message carries, where a mention can be. */
function textOf(envelope: ChatEnvelope): string | null {
  const event = envelope.event
  if (event.kind === 'text') return event.text
  if (event.kind === 'file') return event.text ?? null
  return null
}

/**
 * Stores who the new messages of a Portal channel mention: `@nickname` of a
 * member, or every member for `@here`. Nobody is told they mentioned
 * themselves. Edits don't add mentions.
 */
export async function recordMentions(
  db: Db,
  portalId: string,
  channelId: string,
  authorId: string,
  stored: Stored[],
): Promise<void> {
  const texts = stored.flatMap((e) => {
    const text = textOf(e)
    return text?.includes('@') ? [{ seq: e.seq, text }] : []
  })
  if (!texts.length) return
  const members = await db
    .select({ id: users.id, nickname: users.nickname })
    .from(portalMembers)
    .innerJoin(users, eq(users.id, portalMembers.userId))
    .where(and(eq(portalMembers.portalId, portalId), eq(portalMembers.pending, false)))
  const byName = new Map(members.map((m) => [m.nickname, m.id]))
  const nicknames = members.map((m) => m.nickname)
  const rows = texts.flatMap(({ seq, text }) => {
    const { here, names } = findMentions(text, nicknames)
    const ids = here ? members.map((m) => m.id) : [...names].map((n) => byName.get(n)!)
    return [...new Set(ids)]
      .filter((id) => id && id !== authorId)
      .map((userId) => ({ userId, channelId, seq }))
  })
  if (rows.length) await db.insert(channelMentions).values(rows).onConflictDoNothing()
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
