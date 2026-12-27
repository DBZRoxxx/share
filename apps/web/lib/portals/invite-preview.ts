import type { InvitePreview } from '@share/shared/portal'
import { and, count, eq } from 'drizzle-orm'
import type { Db } from '@/db'
import { portalBans, portalInvites, portalMembers, portals, users } from '@/db/schema'
import { inviteState } from './invites'

/**
 * What an invite shows before accepting: the Portal, who invited and whether it
 * still works. `userId` adds whether that person is already in (or waiting).
 * Null when the code does not exist.
 */
export async function invitePreview(
  db: Db,
  code: string,
  userId: string | null,
): Promise<InvitePreview | null> {
  const [row] = await db
    .select({
      invite: portalInvites,
      portal: portals,
      inviter: { nickname: users.nickname, avatarUrl: users.avatarUrl },
    })
    .from(portalInvites)
    .innerJoin(portals, eq(portals.id, portalInvites.portalId))
    .leftJoin(users, eq(users.id, portalInvites.createdBy))
    .where(eq(portalInvites.code, code))
    .limit(1)
  if (!row) return null

  const [members, membership, ban] = await Promise.all([
    db
      .select({ n: count() })
      .from(portalMembers)
      .where(and(eq(portalMembers.portalId, row.portal.id), eq(portalMembers.pending, false))),
    userId
      ? db
          .select({ pending: portalMembers.pending })
          .from(portalMembers)
          .where(and(eq(portalMembers.portalId, row.portal.id), eq(portalMembers.userId, userId)))
          .limit(1)
      : Promise.resolve([]),
    userId
      ? db
          .select({ userId: portalBans.userId })
          .from(portalBans)
          .where(and(eq(portalBans.portalId, row.portal.id), eq(portalBans.userId, userId)))
          .limit(1)
      : Promise.resolve([]),
  ])
  return {
    code,
    state: inviteState(row.invite, membership[0] ?? null, Date.now(), ban.length > 0),
    portal: {
      id: row.portal.id,
      name: row.portal.name,
      description: row.portal.description,
      iconUrl: row.portal.iconUrl,
      iconHue: row.portal.iconHue,
      memberCount: members[0]?.n ?? 0,
      joinMode: row.portal.joinMode,
    },
    inviter: row.inviter?.nickname
      ? { nickname: row.inviter.nickname, avatarUrl: row.inviter.avatarUrl }
      : null,
    expiresAt: row.invite.expiresAt?.toISOString() ?? null,
  }
}
