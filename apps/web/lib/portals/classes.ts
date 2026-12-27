import {
  basePermissions,
  channelPermissions,
  has,
  P,
  rankOf,
  sortClasses,
  NO_OVERRIDES,
  type ChannelOverrides,
  type PortalClass,
} from '@share/shared/permissions'
import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '@/db'
import {
  channelMemberOverrides,
  channelOverrides,
  portalClasses,
  portalMemberClasses,
  portalMembers,
  type PortalClassRow,
} from '@/db/schema'
import type { Membership } from './permissions'

/** A Portal's Classes, as the permission rules need them. */
export interface PortalAuthz {
  /** The id of @todos, which is the Portal's id. */
  defaultClassId: string
  /** Every Class, @todos included, top first. */
  classes: PortalClass[]
  /** @todos' bits. */
  everyone: number
}

export const toClass = (row: PortalClassRow): PortalClass => ({
  id: row.id,
  name: row.name,
  color: row.color,
  position: row.position,
  permissions: row.permissions,
  hoist: row.hoist,
  isDefault: row.id === row.portalId,
})

export function authzOf(portalId: string, rows: PortalClassRow[]): PortalAuthz {
  const classes = sortClasses(rows.filter((r) => r.portalId === portalId).map(toClass))
  return {
    defaultClassId: portalId,
    classes,
    everyone: classes.find((c) => c.isDefault)?.permissions ?? 0,
  }
}

export async function classRowsOf(db: Db, portalIds: string[]): Promise<PortalClassRow[]> {
  if (!portalIds.length) return []
  return db.select().from(portalClasses).where(inArray(portalClasses.portalId, portalIds))
}

export async function loadAuthz(db: Db, portalId: string): Promise<PortalAuthz> {
  return authzOf(portalId, await classRowsOf(db, [portalId]))
}

/** Class ids per Portal of one person. */
export async function classIdsOfUser(
  db: Db,
  userId: string,
  portalIds: string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (!portalIds.length) return out
  const rows = await db
    .select({ portalId: portalMemberClasses.portalId, classId: portalMemberClasses.classId })
    .from(portalMemberClasses)
    .where(
      and(eq(portalMemberClasses.userId, userId), inArray(portalMemberClasses.portalId, portalIds)),
    )
  for (const r of rows) out.set(r.portalId, [...(out.get(r.portalId) ?? []), r.classId])
  return out
}

/** Class ids per member of a Portal. */
export async function classIdsByMember(db: Db, portalId: string): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ userId: portalMemberClasses.userId, classId: portalMemberClasses.classId })
    .from(portalMemberClasses)
    .where(eq(portalMemberClasses.portalId, portalId))
  const out = new Map<string, string[]>()
  for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), r.classId])
  return out
}

/** Overrides per channel id. */
export async function overridesOf(
  db: Db,
  channelIds: string[],
): Promise<Map<string, ChannelOverrides>> {
  const out = new Map<string, ChannelOverrides>()
  if (!channelIds.length) return out
  const [classRows, memberRows] = await Promise.all([
    db.select().from(channelOverrides).where(inArray(channelOverrides.channelId, channelIds)),
    db
      .select()
      .from(channelMemberOverrides)
      .where(inArray(channelMemberOverrides.channelId, channelIds)),
  ])
  const of = (channelId: string) => {
    let entry = out.get(channelId)
    if (!entry) out.set(channelId, (entry = { classes: [], members: [] }))
    return entry
  }
  for (const r of classRows) {
    of(r.channelId).classes.push({ classId: r.classId, allow: r.allow, deny: r.deny })
  }
  for (const r of memberRows) {
    of(r.channelId).members.push({ userId: r.userId, allow: r.allow, deny: r.deny })
  }
  return out
}

export function membershipOf(
  authz: PortalAuthz,
  input: { userId: string; pending: boolean; owner: boolean; classIds: string[] },
): Membership {
  const classIds = input.classIds.filter((id) => authz.classes.some((c) => c.id === id))
  return {
    ...input,
    classIds,
    permissions: basePermissions({
      owner: input.owner,
      everyone: authz.everyone,
      memberClasses: authz.classes.filter((c) => !c.isDefault && classIds.includes(c.id)),
    }),
    rank: rankOf(input.owner, classIds, authz.classes),
  }
}

/** A member's bits in one channel of the Portal. */
export function channelPermsOf(
  authz: PortalAuthz,
  membership: Pick<Membership, 'userId' | 'permissions' | 'classIds'>,
  overrides: ChannelOverrides,
): number {
  return channelPermissions(membership.permissions, {
    defaultClassId: authz.defaultClassId,
    memberClassIds: membership.classIds,
    overrides: overrides.classes,
    own: overrides.members.find((o) => o.userId === membership.userId),
  })
}

/** Every active member of a Portal with their bits (for fan-out and notifications). */
export async function activeMemberships(
  db: Db,
  portalId: string,
  ownerId: string,
  authz?: PortalAuthz,
): Promise<Membership[]> {
  const [rows, byMember, loaded] = await Promise.all([
    db
      .select({ userId: portalMembers.userId })
      .from(portalMembers)
      .where(and(eq(portalMembers.portalId, portalId), eq(portalMembers.pending, false))),
    classIdsByMember(db, portalId),
    authz ? Promise.resolve(authz) : loadAuthz(db, portalId),
  ])
  return rows.map((r) =>
    membershipOf(loaded, {
      userId: r.userId,
      pending: false,
      owner: r.userId === ownerId,
      classIds: byMember.get(r.userId) ?? [],
    }),
  )
}

/** Who can see a channel with these overrides. */
export function viewersOf(
  authz: PortalAuthz,
  members: Membership[],
  overrides: ChannelOverrides,
): Membership[] {
  return members.filter((m) => has(channelPermsOf(authz, m, overrides), P.VIEW_CHANNELS))
}

/** The ids of these channels the member can see. */
export async function visibleChannelIds(
  db: Db,
  authz: PortalAuthz,
  membership: Pick<Membership, 'userId' | 'permissions' | 'classIds'>,
  channelIds: string[],
): Promise<Set<string>> {
  const overrides = await overridesOf(db, channelIds)
  return new Set(
    channelIds.filter((id) =>
      has(channelPermsOf(authz, membership, overrides.get(id) ?? NO_OVERRIDES), P.VIEW_CHANNELS),
    ),
  )
}
