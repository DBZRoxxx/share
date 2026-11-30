import type { ChatEnvelope, ChatEventsResponse } from '@share/shared/chat'
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { channelEvents, channelMeta } from '@/db/schema'
import type { PlannedEvent } from '@/lib/chat-plan'

/**
 * Event log of a text channel in Postgres, the same format as the room chat
 * (lib/chat-db.ts) but kept for good. Seqs are per channel and handed out by
 * bumping `channels.last_seq`: that row lock orders concurrent writers, so a
 * reader that asks for `after=<seq>` never skips an event committed later with
 * a lower seq. Retried events (same id) are skipped and may leave a gap.
 */

const PAGE = 500

export async function getChannelMeta(
  db: Db,
  channelId: string,
  fields: string[],
): Promise<Map<string, string>> {
  if (!fields.length) return new Map()
  const rows = await db
    .select({ key: channelMeta.key, value: channelMeta.value })
    .from(channelMeta)
    .where(and(eq(channelMeta.channelId, channelId), inArray(channelMeta.key, fields)))
  return new Map(rows.map((r) => [r.key, r.value]))
}

export type StoredEnvelope = ChatEnvelope & { seq: number }

/** Stores the planned events and their metadata in one statement; returns the new ones. */
export async function appendChannelEvents(
  db: Db,
  channelId: string,
  authorId: string,
  planned: PlannedEvent[],
): Promise<StoredEnvelope[]> {
  if (!planned.length) return []
  const incoming = JSON.stringify(
    planned.map((e, ord) => ({ event_id: e.id, envelope: e.member, ord })),
  )
  const meta = JSON.stringify(planned.flatMap((e) => e.meta.map(([k, v]) => ({ k, v }))))
  const result = await db.execute<{ seq: string | number; envelope: string }>(sql`
    with incoming as (
      select * from jsonb_to_recordset(${incoming}::jsonb) as x(event_id text, envelope text, ord int)
    ),
    fresh as (
      select i.* from incoming i
      where not exists (
        select 1 from channel_events e where e.channel_id = ${channelId}::uuid and e.event_id = i.event_id
      )
    ),
    bump as (
      update channels set last_seq = last_seq + (select count(*) from fresh)
      where id = ${channelId}::uuid
      returning last_seq
    ),
    meta as (
      insert into channel_meta (channel_id, key, value)
      select ${channelId}::uuid, m.k, m.v from jsonb_to_recordset(${meta}::jsonb) as m(k text, v text)
      on conflict (channel_id, key) do update set value = excluded.value
    ),
    ins as (
      insert into channel_events (channel_id, seq, event_id, author_id, envelope)
      select ${channelId}::uuid,
             (select last_seq from bump) - (select count(*) from fresh) + row_number() over (order by ord),
             event_id, ${authorId}::uuid, envelope
      from fresh
      on conflict do nothing
      returning seq, envelope
    )
    select seq, envelope from ins order by seq
  `)
  return result.rows.map((r) => ({
    ...(JSON.parse(r.envelope) as ChatEnvelope),
    seq: Number(r.seq),
  }))
}

export async function listChannelEvents(
  db: Db,
  channelId: string,
  after: number,
): Promise<ChatEventsResponse> {
  const rows = await db
    .select({ seq: channelEvents.seq, envelope: channelEvents.envelope })
    .from(channelEvents)
    .where(and(eq(channelEvents.channelId, channelId), gt(channelEvents.seq, after)))
    .orderBy(asc(channelEvents.seq))
    .limit(PAGE + 1)
  const page = rows.slice(0, PAGE)
  const events = page.map((r) => ({ ...(JSON.parse(r.envelope) as ChatEnvelope), seq: r.seq }))
  return { events, cursor: page.at(-1)?.seq ?? after, more: rows.length > PAGE }
}

/** Blob pathname prefix for an attachment of a text channel; uploads must stay inside it. */
export const channelUploadPrefix = (channelId: string, fileId: string) =>
  `channels/${channelId}/${fileId}/`
