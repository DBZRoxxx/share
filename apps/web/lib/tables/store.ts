import { effectivePresence } from '@share/shared/social'
import {
  normalizeSystems,
  type TableDetail,
  type TableMember,
  type TableSeat,
  type TableSummary,
} from '@share/shared/table'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { Db } from '@/db'
import {
  characters,
  tableMembers,
  tableRsvps,
  tables,
  users,
  type ChannelRow,
  type TableRow,
} from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { speakingId } from '@/lib/sheets/in-play'
import { getPresence } from '@/lib/social/presence'

/** A scheduled session stays up until 12 hours after its time, then is past. */
const SCHEDULE_GRACE_MS = 12 * 3_600_000

/** The scheduled session, unless it is already past. */
export function upcoming(at: Date | null, now = Date.now()): Date | null {
  return at && at.getTime() + SCHEDULE_GRACE_MS > now ? at : null
}

export async function tableRow(db: Db, channelId: string): Promise<TableRow | null> {
  const [row] = await db.select().from(tables).where(eq(tables.channelId, channelId)).limit(1)
  return row ?? null
}

export async function seatOf(db: Db, channelId: string, userId: string): Promise<TableSeat | null> {
  const [row] = await db
    .select({ tag: tableMembers.tag, admin: tableMembers.admin })
    .from(tableMembers)
    .where(and(eq(tableMembers.channelId, channelId), eq(tableMembers.userId, userId)))
    .limit(1)
  return row ? { userId, ...row } : null
}

/** Everything the mesa screen shows. */
export async function tableDetail(
  db: Db,
  channel: ChannelRow,
  table: TableRow,
  me: string,
): Promise<TableDetail> {
  const [rows, characterRows, rsvps] = await Promise.all([
    db
      .select({
        userId: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        status: users.status,
        tag: tableMembers.tag,
        admin: tableMembers.admin,
        seat: tableMembers.seat,
        characterId: tableMembers.characterId,
        diceColor: tableMembers.diceColor,
      })
      .from(tableMembers)
      .innerJoin(users, eq(users.id, tableMembers.userId))
      .where(eq(tableMembers.channelId, channel.id)),
    // Only names and portraits: the sheets stay private to their owner and the Mestre.
    db
      .select({
        id: characters.id,
        ownerId: characters.ownerId,
        name: characters.name,
        portraitUrl: characters.portraitUrl,
      })
      .from(characters)
      .where(eq(characters.channelId, channel.id))
      .orderBy(asc(characters.createdAt)),
    table.nextSessionAt
      ? db
          .select({ userId: tableRsvps.userId, answer: tableRsvps.answer })
          .from(tableRsvps)
          .where(
            and(
              eq(tableRsvps.channelId, channel.id),
              eq(tableRsvps.sessionAt, table.nextSessionAt),
            ),
          )
      : Promise.resolve([]),
  ])
  const redis = getRedis()
  const live = redis
    ? await getPresence(
        redis,
        rows.map((r) => r.userId),
      ).catch(() => new Map())
    : new Map()
  const order = { mestre: 0, jogador: 1, espectador: 2 } as const
  const members: TableMember[] = rows
    .map((r) => {
      // The Mestre plays everyone else: who they are about to speak as is not
      // for the players to know.
      const told = r.tag !== 'mestre' || r.userId === me
      const own = told ? characterRows.filter((c) => c.ownerId === r.userId) : []
      const characterId = speakingId(
        r.tag,
        r.characterId,
        own.map((c) => c.id),
      )
      const character = own.find((c) => c.id === characterId)
      return {
        ...r,
        status: effectivePresence(r.status, live.get(r.userId) ?? null).status,
        characterId,
        characterName: character?.name ?? null,
        characterPortraitUrl: character?.portraitUrl ?? null,
      }
    })
    .sort((a, b) => order[a.tag] - order[b.tag] || a.nickname.localeCompare(b.nickname))
  const mine = members.find((m) => m.userId === me)
  const nextAt = upcoming(table.nextSessionAt)
  return {
    channelId: channel.id,
    portalId: channel.portalId!,
    name: channel.name,
    systems: normalizeSystems(table.systems),
    mestreLabel: table.mestreLabel,
    session: {
      next: nextAt
        ? {
            at: nextAt.toISOString(),
            note: table.nextSessionNote,
            going: rsvps.filter((r) => r.answer === 'yes').map((r) => r.userId),
            notGoing: rsvps.filter((r) => r.answer === 'no').map((r) => r.userId),
          }
        : null,
    },
    members,
    me: mine ? { userId: me, tag: mine.tag, admin: mine.admin } : null,
  }
}

/** Summaries of these mesas for the Portal's channel list, by channel id. */
export async function tableSummaries(
  db: Db,
  channelIds: string[],
): Promise<Map<string, TableSummary>> {
  const out = new Map<string, TableSummary>()
  if (!channelIds.length) return out
  const [rows, rsvps] = await Promise.all([
    db.select().from(tables).where(inArray(tables.channelId, channelIds)),
    db
      .select({
        channelId: tableRsvps.channelId,
        sessionAt: tableRsvps.sessionAt,
        answer: tableRsvps.answer,
      })
      .from(tableRsvps)
      .where(and(inArray(tableRsvps.channelId, channelIds), eq(tableRsvps.answer, 'yes'))),
  ])
  for (const t of rows) {
    const next = upcoming(t.nextSessionAt)
    const at = next?.getTime()
    out.set(t.channelId, {
      systems: normalizeSystems(t.systems),
      nextSessionAt: next?.toISOString() ?? null,
      going: at
        ? rsvps.filter((r) => r.channelId === t.channelId && r.sessionAt.getTime() === at).length
        : 0,
    })
  }
  return out
}

/** User ids of a mesa's Mestres. */
export async function mestreIds(db: Db, channelId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: tableMembers.userId })
    .from(tableMembers)
    .where(and(eq(tableMembers.channelId, channelId), eq(tableMembers.tag, 'mestre')))
  return rows.map((r) => r.userId)
}
