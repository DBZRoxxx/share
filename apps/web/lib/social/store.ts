import { effectivePresence, type UserSummary } from '@share/shared/social'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { blocks, friendships, portalMembers, users } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { pair, type PairFacts } from './friendship'
import { getPresence } from './presence'

/** Friendship row and blocks between two people. */
export async function pairFacts(db: Db, me: string, other: string): Promise<PairFacts> {
  const { userLow, userHigh } = pair(me, other)
  const [rows, blockRows] = await Promise.all([
    db
      .select({ requestedBy: friendships.requestedBy, status: friendships.status })
      .from(friendships)
      .where(and(eq(friendships.userLow, userLow), eq(friendships.userHigh, userHigh)))
      .limit(1),
    db
      .select({ blockerId: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, me), eq(blocks.blockedId, other)),
          and(eq(blocks.blockerId, other), eq(blocks.blockedId, me)),
        ),
      ),
  ])
  return {
    row: rows[0] ?? null,
    iBlocked: blockRows.some((b) => b.blockerId === me),
    blockedMe: blockRows.some((b) => b.blockerId === other),
  }
}

/** Portais both are active members of. */
export async function mutualPortalIds(db: Db, a: string, b: string): Promise<string[]> {
  const rows = await db.execute<{ portal_id: string }>(sql`
    select m1.portal_id from portal_members m1
    join portal_members m2 on m2.portal_id = m1.portal_id
    where m1.user_id = ${a}::uuid and m2.user_id = ${b}::uuid
      and not m1.pending and not m2.pending
  `)
  return rows.rows.map((r) => r.portal_id)
}

/** Accepted companheiros of a person. */
export async function friendIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ userLow: friendships.userLow, userHigh: friendships.userHigh })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, 'accepted'),
        or(eq(friendships.userLow, userId), eq(friendships.userHigh, userId)),
      ),
    )
  return rows.map((r) => (r.userLow === userId ? r.userHigh : r.userLow))
}

/** Everyone who shares a Portal with the person (for presence in member lists). */
export async function portalIdsOf(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ portalId: portalMembers.portalId })
    .from(portalMembers)
    .where(and(eq(portalMembers.userId, userId), eq(portalMembers.pending, false)))
  return rows.map((r) => r.portalId)
}

/** Name, photo and effective presence of these people, in the order given. */
export async function userSummaries(db: Db, ids: string[]): Promise<UserSummary[]> {
  if (!ids.length) return []
  const redis = getRedis()
  const [rows, live] = await Promise.all([
    db
      .select({
        id: users.id,
        nickname: users.nickname,
        avatarUrl: users.avatarUrl,
        status: users.status,
      })
      .from(users)
      .where(inArray(users.id, ids)),
    redis ? getPresence(redis, ids).catch(() => new Map()) : Promise.resolve(new Map()),
  ])
  const byId = new Map(rows.map((r) => [r.id, r]))
  return ids.flatMap((id) => {
    const r = byId.get(id)
    if (!r) return []
    return [
      {
        id: r.id,
        nickname: r.nickname,
        avatarUrl: r.avatarUrl,
        presence: effectivePresence(r.status, live.get(id) ?? null),
      },
    ]
  })
}
