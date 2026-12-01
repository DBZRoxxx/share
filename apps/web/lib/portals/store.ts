import type { Portal, PortalMember, PortalsResponse, PortalSummary } from '@share/shared/portal'
import { and, count, eq, inArray, sql } from 'drizzle-orm'
import { effectivePresence } from '@share/shared/social'
import type { Db } from '@/db'
import { getRedis } from '@/lib/chat-db'
import { getPresence } from '@/lib/social/presence'
import {
  channelReads,
  channels,
  portalMembers,
  portals,
  users,
  type ChannelRow,
  type PortalRow,
} from '@/db/schema'
import { byPosition, toChannel } from './channels'
import type { Membership } from './permissions'
import type { TableSummary } from '@share/shared/table'
import { tableSummaries } from '@/lib/tables/store'
import { unreadMentions } from './mentions'

const tableIds = (rows: ChannelRow[]) => rows.filter((c) => c.kind === 'table').map((c) => c.id)

export function toPortal(row: PortalRow, memberCount: number): Portal {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    iconUrl: row.iconUrl,
    iconHue: row.iconHue,
    joinMode: row.joinMode,
    invitePolicy: row.invitePolicy,
    ownerId: row.ownerId,
    memberCount,
  }
}

/** The Portal and the caller's place in it (null when not a member). */
export async function loadPortal(
  db: Db,
  portalId: string,
  userId: string,
): Promise<{ portal: PortalRow; membership: Membership | null } | null> {
  const [row] = await db
    .select({ portal: portals, role: portalMembers.role, pending: portalMembers.pending })
    .from(portals)
    .leftJoin(
      portalMembers,
      and(eq(portalMembers.portalId, portals.id), eq(portalMembers.userId, userId)),
    )
    .where(eq(portals.id, portalId))
    .limit(1)
  if (!row) return null
  return {
    portal: row.portal,
    membership:
      row.role === null
        ? null
        : {
            userId,
            role: row.role,
            pending: row.pending ?? false,
            owner: row.portal.ownerId === userId,
          },
  }
}

export async function memberOf(
  db: Db,
  portal: PortalRow,
  userId: string,
): Promise<Membership | null> {
  const [row] = await db
    .select({ role: portalMembers.role, pending: portalMembers.pending })
    .from(portalMembers)
    .where(and(eq(portalMembers.portalId, portal.id), eq(portalMembers.userId, userId)))
    .limit(1)
  return row ? { userId, ...row, owner: portal.ownerId === userId } : null
}

async function memberCounts(db: Db, portalIds: string[]): Promise<Map<string, number>> {
  if (!portalIds.length) return new Map()
  const rows = await db
    .select({ portalId: portalMembers.portalId, n: count() })
    .from(portalMembers)
    .where(and(inArray(portalMembers.portalId, portalIds), eq(portalMembers.pending, false)))
    .groupBy(portalMembers.portalId)
  return new Map(rows.map((r) => [r.portalId, r.n]))
}

export async function channelsOf(db: Db, portalIds: string[]): Promise<ChannelRow[]> {
  if (!portalIds.length) return []
  return db.select().from(channels).where(inArray(channels.portalId, portalIds))
}

/** Every Portal the user belongs to, with channels and read positions. */
export async function listPortals(db: Db, userId: string): Promise<Omit<PortalsResponse, 'voice'>> {
  const rows = await db
    .select({ portal: portals, role: portalMembers.role, pending: portalMembers.pending })
    .from(portalMembers)
    .innerJoin(portals, eq(portals.id, portalMembers.portalId))
    .where(eq(portalMembers.userId, userId))
  const joined = rows.filter((r) => !r.pending)
  const ids = joined.map((r) => r.portal.id)
  const [counts, channelRows, reads] = await Promise.all([
    memberCounts(db, ids),
    channelsOf(db, ids),
    ids.length
      ? db
          .select({ channelId: channelReads.channelId, lastSeq: channelReads.lastSeq })
          .from(channelReads)
          .innerJoin(channels, eq(channels.id, channelReads.channelId))
          .where(and(eq(channelReads.userId, userId), inArray(channels.portalId, ids)))
      : Promise.resolve([]),
  ])
  const readMap = Object.fromEntries(reads.map((r) => [r.channelId, r.lastSeq]))
  const [tableMap, mentions] = await Promise.all([
    tableSummaries(db, tableIds(channelRows)),
    unreadMentions(db, userId, ids),
  ])
  const portalsOut: PortalSummary[] = joined.map((r) =>
    summary(
      r.portal,
      r.role,
      counts.get(r.portal.id) ?? 0,
      channelRows,
      readMap,
      tableMap,
      mentions,
    ),
  )
  portalsOut.sort((a, b) => a.name.localeCompare(b.name))
  return {
    portals: portalsOut,
    pending: rows
      .filter((r) => r.pending)
      .map((r) => ({
        id: r.portal.id,
        name: r.portal.name,
        iconUrl: r.portal.iconUrl,
        iconHue: r.portal.iconHue,
      })),
  }
}

export async function portalSummary(
  db: Db,
  portal: PortalRow,
  membership: Membership,
): Promise<PortalSummary> {
  const [counts, channelRows, reads] = await Promise.all([
    memberCounts(db, [portal.id]),
    channelsOf(db, [portal.id]),
    db
      .select({ channelId: channelReads.channelId, lastSeq: channelReads.lastSeq })
      .from(channelReads)
      .innerJoin(channels, eq(channels.id, channelReads.channelId))
      .where(and(eq(channelReads.userId, membership.userId), eq(channels.portalId, portal.id))),
  ])
  const [tableMap, mentions] = await Promise.all([
    tableSummaries(db, tableIds(channelRows)),
    unreadMentions(db, membership.userId, [portal.id]),
  ])
  return summary(
    portal,
    membership.role,
    counts.get(portal.id) ?? 0,
    channelRows,
    Object.fromEntries(reads.map((r) => [r.channelId, r.lastSeq])),
    tableMap,
    mentions,
  )
}

function summary(
  portal: PortalRow,
  role: PortalSummary['role'],
  memberCount: number,
  channelRows: ChannelRow[],
  reads: Record<string, number>,
  tableMap: Map<string, TableSummary>,
  mentions: Record<string, number[]>,
): PortalSummary {
  const own = channelRows.filter((c) => c.portalId === portal.id).sort(byPosition)
  return {
    ...toPortal(portal, memberCount),
    role,
    channels: own.map((c) => {
      const table = tableMap.get(c.id)
      return table ? { ...toChannel(c), table } : toChannel(c)
    }),
    reads: Object.fromEntries(own.filter((c) => c.id in reads).map((c) => [c.id, reads[c.id]!])),
    mentions: Object.fromEntries(
      own.filter((c) => c.id in mentions).map((c) => [c.id, mentions[c.id]!]),
    ),
  }
}

export async function listMembers(db: Db, portal: PortalRow): Promise<PortalMember[]> {
  const rows = await db
    .select({
      userId: users.id,
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      status: users.status,
      role: portalMembers.role,
      pending: portalMembers.pending,
      joinedAt: portalMembers.joinedAt,
    })
    .from(portalMembers)
    .innerJoin(users, eq(users.id, portalMembers.userId))
    .where(eq(portalMembers.portalId, portal.id))
  // Status as others see it: what they chose while the app is open, offline otherwise.
  const redis = getRedis()
  const live = redis
    ? await getPresence(
        redis,
        rows.map((r) => r.userId),
      ).catch(() => new Map())
    : new Map()
  return rows
    .map((r) => ({
      ...r,
      status: effectivePresence(r.status, live.get(r.userId) ?? null).status,
      owner: r.userId === portal.ownerId,
      joinedAt: r.joinedAt.toISOString(),
    }))
    .sort(
      (a, b) =>
        Number(a.pending) - Number(b.pending) ||
        Number(b.role === 'admin') - Number(a.role === 'admin') ||
        a.nickname.localeCompare(b.nickname),
    )
}

/** User ids of the Portal's active members (for telling each of them about a change). */
export async function memberIds(db: Db, portalId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: portalMembers.userId })
    .from(portalMembers)
    .where(eq(portalMembers.portalId, portalId))
  return rows.map((r) => r.userId)
}

/** Admin user ids, for telling them someone is waiting for approval. */
export async function adminIds(db: Db, portalId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: portalMembers.userId })
    .from(portalMembers)
    .where(
      and(
        eq(portalMembers.portalId, portalId),
        eq(portalMembers.role, 'admin'),
        eq(portalMembers.pending, false),
      ),
    )
  return rows.map((r) => r.userId)
}

/** Sets updated_at on a Portal row in the same statement as other changes. */
export const touched = () => ({ updatedAt: sql`now()` })
