import { has, NO_OVERRIDES, P, type ChannelOverrides } from '@share/shared/permissions'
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
import {
  activeMemberships,
  authzOf,
  channelPermsOf,
  classIdsByMember,
  classIdsOfUser,
  classRowsOf,
  loadAuthz,
  membershipOf,
  overridesOf,
  type PortalAuthz,
} from './classes'

const tableIds = (rows: ChannelRow[]) => rows.filter((c) => c.kind === 'table').map((c) => c.id)

export function toPortal(row: PortalRow, memberCount: number): Portal {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    iconUrl: row.iconUrl,
    iconHue: row.iconHue,
    joinMode: row.joinMode,
    ownerId: row.ownerId,
    memberCount,
  }
}

/** The Portal, its Classes and the caller's place in it (null when not a member). */
export async function loadPortal(
  db: Db,
  portalId: string,
  userId: string,
): Promise<{ portal: PortalRow; membership: Membership | null; authz: PortalAuthz } | null> {
  const [[row], authz, classIds] = await Promise.all([
    db
      .select({ portal: portals, pending: portalMembers.pending })
      .from(portals)
      .leftJoin(
        portalMembers,
        and(eq(portalMembers.portalId, portals.id), eq(portalMembers.userId, userId)),
      )
      .where(eq(portals.id, portalId))
      .limit(1),
    loadAuthz(db, portalId),
    classIdsOfUser(db, userId, [portalId]),
  ])
  if (!row) return null
  return {
    portal: row.portal,
    authz,
    membership:
      row.pending === null
        ? null
        : membershipOf(authz, {
            userId,
            pending: row.pending,
            owner: row.portal.ownerId === userId,
            classIds: classIds.get(portalId) ?? [],
          }),
  }
}

/** Someone else's place in a Portal already loaded. */
export async function memberOf(
  db: Db,
  portal: PortalRow,
  authz: PortalAuthz,
  userId: string,
): Promise<Membership | null> {
  const [[row], classIds] = await Promise.all([
    db
      .select({ pending: portalMembers.pending })
      .from(portalMembers)
      .where(and(eq(portalMembers.portalId, portal.id), eq(portalMembers.userId, userId)))
      .limit(1),
    classIdsOfUser(db, userId, [portal.id]),
  ])
  return row
    ? membershipOf(authz, {
        userId,
        pending: row.pending,
        owner: portal.ownerId === userId,
        classIds: classIds.get(portal.id) ?? [],
      })
    : null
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
    .select({ portal: portals, pending: portalMembers.pending })
    .from(portalMembers)
    .innerJoin(portals, eq(portals.id, portalMembers.portalId))
    .where(eq(portalMembers.userId, userId))
  const joined = rows.filter((r) => !r.pending)
  const ids = joined.map((r) => r.portal.id)
  const [counts, channelRows, classRows, classIds, reads] = await Promise.all([
    memberCounts(db, ids),
    channelsOf(db, ids),
    classRowsOf(db, ids),
    classIdsOfUser(db, userId, ids),
    ids.length
      ? db
          .select({ channelId: channelReads.channelId, lastSeq: channelReads.lastSeq })
          .from(channelReads)
          .innerJoin(channels, eq(channels.id, channelReads.channelId))
          .where(and(eq(channelReads.userId, userId), inArray(channels.portalId, ids)))
      : Promise.resolve([]),
  ])
  const readMap = Object.fromEntries(reads.map((r) => [r.channelId, r.lastSeq]))
  const [tableMap, mentions, overrides] = await Promise.all([
    tableSummaries(db, tableIds(channelRows)),
    unreadMentions(db, userId, ids),
    overridesOf(
      db,
      channelRows.map((c) => c.id),
    ),
  ])
  const portalsOut: PortalSummary[] = joined.map((r) => {
    const authz = authzOf(r.portal.id, classRows)
    const membership = membershipOf(authz, {
      userId,
      pending: false,
      owner: r.portal.ownerId === userId,
      classIds: classIds.get(r.portal.id) ?? [],
    })
    return summary(r.portal, authz, membership, counts.get(r.portal.id) ?? 0, {
      channelRows,
      overrides,
      reads: readMap,
      tableMap,
      mentions,
    })
  })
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
  authz?: PortalAuthz,
): Promise<PortalSummary> {
  const [counts, channelRows, loaded, reads] = await Promise.all([
    memberCounts(db, [portal.id]),
    channelsOf(db, [portal.id]),
    authz ? Promise.resolve(authz) : loadAuthz(db, portal.id),
    db
      .select({ channelId: channelReads.channelId, lastSeq: channelReads.lastSeq })
      .from(channelReads)
      .innerJoin(channels, eq(channels.id, channelReads.channelId))
      .where(and(eq(channelReads.userId, membership.userId), eq(channels.portalId, portal.id))),
  ])
  const [tableMap, mentions, overrides] = await Promise.all([
    tableSummaries(db, tableIds(channelRows)),
    unreadMentions(db, membership.userId, [portal.id]),
    overridesOf(
      db,
      channelRows.map((c) => c.id),
    ),
  ])
  // Classes may have changed since the caller's membership was computed.
  const fresh = membershipOf(loaded, membership)
  return summary(portal, loaded, fresh, counts.get(portal.id) ?? 0, {
    channelRows,
    overrides,
    reads: Object.fromEntries(reads.map((r) => [r.channelId, r.lastSeq])),
    tableMap,
    mentions,
  })
}

function summary(
  portal: PortalRow,
  authz: PortalAuthz,
  membership: Membership,
  memberCount: number,
  data: {
    channelRows: ChannelRow[]
    overrides: Map<string, ChannelOverrides>
    reads: Record<string, number>
    tableMap: Map<string, TableSummary>
    mentions: Record<string, number[]>
  },
): PortalSummary {
  const { reads, tableMap, mentions } = data
  // Channels the caller cannot see are left out, with their reads and mentions.
  const own = data.channelRows
    .filter((c) => c.portalId === portal.id)
    .sort(byPosition)
    .map((c) => {
      const overrides = data.overrides.get(c.id) ?? NO_OVERRIDES
      return toChannel(c, channelPermsOf(authz, membership, overrides), authz, overrides)
    })
    .filter((c) => has(c.permissions, P.VIEW_CHANNELS))
  return {
    ...toPortal(portal, memberCount),
    permissions: membership.permissions,
    classIds: membership.classIds,
    classes: authz.classes,
    channels: own.map((c) => {
      const table = tableMap.get(c.id)
      return table ? { ...c, table } : c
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
      pending: portalMembers.pending,
      joinedAt: portalMembers.joinedAt,
    })
    .from(portalMembers)
    .innerJoin(users, eq(users.id, portalMembers.userId))
    .where(eq(portalMembers.portalId, portal.id))
  // Status as others see it: what they chose while the app is open, offline otherwise.
  const redis = getRedis()
  const [live, classIds] = await Promise.all([
    redis
      ? getPresence(
          redis,
          rows.map((r) => r.userId),
        ).catch(() => new Map())
      : Promise.resolve(new Map()),
    classIdsByMember(db, portal.id),
  ])
  return rows
    .map((r) => ({
      ...r,
      status: effectivePresence(r.status, live.get(r.userId) ?? null).status,
      classIds: classIds.get(r.userId) ?? [],
      owner: r.userId === portal.ownerId,
      joinedAt: r.joinedAt.toISOString(),
    }))
    .sort((a, b) => Number(a.pending) - Number(b.pending) || a.nickname.localeCompare(b.nickname))
}

/** User ids of the Portal's active members (for telling each of them about a change). */
export async function memberIds(db: Db, portalId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: portalMembers.userId })
    .from(portalMembers)
    .where(eq(portalMembers.portalId, portalId))
  return rows.map((r) => r.userId)
}

/** Who can approve requests, for telling them someone is waiting. */
export async function approverIds(db: Db, portalId: string, ownerId: string): Promise<string[]> {
  const members = await activeMemberships(db, portalId, ownerId)
  return members.filter((m) => has(m.permissions, P.APPROVE_MEMBERS)).map((m) => m.userId)
}

/** Sets updated_at on a Portal row in the same statement as other changes. */
export const touched = () => ({ updatedAt: sql`now()` })
