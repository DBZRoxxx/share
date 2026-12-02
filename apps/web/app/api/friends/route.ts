import type { ErrorResponse } from '@share/shared'
import { friendRequestSchema, type FriendsResponse, type UserSummary } from '@share/shared/social'
import { and, eq, or, sql } from 'drizzle-orm'
import { blocks, friendships, users } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { readBody } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { pair, requestOutcome } from '@/lib/social/friendship'
import { pairFacts, userSummaries } from '@/lib/social/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
const askKit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS

/** Amigos (with presence), requests both ways, and who the caller blocked. */
export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const myId = me.user.id

  const [rows, blocked] = await Promise.all([
    me.db
      .select()
      .from(friendships)
      .where(or(eq(friendships.userLow, myId), eq(friendships.userHigh, myId))),
    me.db.select({ id: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, myId)),
  ])
  const otherOf = (r: (typeof rows)[number]) => (r.userLow === myId ? r.userHigh : r.userLow)
  const accepted = rows.filter((r) => r.status === 'accepted')
  const incoming = rows.filter((r) => r.status === 'pending' && r.requestedBy !== myId)
  const outgoing = rows.filter((r) => r.status === 'pending' && r.requestedBy === myId)
  const summaries = await userSummaries(me.db, [
    ...new Set([...rows.map(otherOf), ...blocked.map((b) => b.id)]),
  ])
  const byId = new Map(summaries.map((s) => [s.id, s]))
  const pick = (list: typeof rows) =>
    list.flatMap((r) => {
      const s = byId.get(otherOf(r))
      return s ? [s] : []
    })

  return kit.json<FriendsResponse>({
    friends: accepted
      .flatMap((r) => {
        const s = byId.get(otherOf(r))
        return s ? [{ ...s, since: (r.acceptedAt ?? r.createdAt).toISOString() }] : []
      })
      .sort((a, b) => a.nickname.localeCompare(b.nickname)),
    incoming: incoming.flatMap((r) => {
      const s = byId.get(otherOf(r))
      return s ? [{ ...s, requestedAt: r.createdAt.toISOString() }] : []
    }),
    outgoing: pick(outgoing),
    blocked: blocked.flatMap((b) => {
      const s = byId.get(b.id)
      return s ? [{ id: s.id, nickname: s.nickname, avatarUrl: s.avatarUrl }] : []
    }),
  })
}

/** Asks someone, by nickname, to be an amigo (accepts if they had asked first). */
export async function POST(request: Request) {
  const limited = askKit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const body = await readBody(request, friendRequestSchema, kit.CORS)
  if (body instanceof Response) return body

  const [target] = await me.db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.nickname}) = lower(${body.nickname})`)
    .limit(1)
  if (!target) {
    return kit.json<ErrorResponse>(
      { error: 'Ninguém com esse nickname.', code: 'user_not_found' },
      404,
    )
  }
  const outcome = requestOutcome(
    me.user.id,
    target.id,
    await pairFacts(me.db, me.user.id, target.id),
  )
  const { userLow, userHigh } = pair(me.user.id, target.id)
  switch (outcome) {
    case 'self':
      return kit.json<ErrorResponse>({ error: 'Esse é você.', code: 'self' }, 400)
    case 'blocked':
      return kit.json<ErrorResponse>(
        { error: 'Não dá para adicionar essa pessoa.', code: 'blocked' },
        403,
      )
    case 'already-friends':
    case 'already-asked':
      break
    case 'accept':
      await me.db
        .update(friendships)
        .set({ status: 'accepted', acceptedAt: new Date() })
        .where(and(eq(friendships.userLow, userLow), eq(friendships.userHigh, userHigh)))
      break
    case 'create':
      await me.db
        .insert(friendships)
        .values({ userLow, userHigh, requestedBy: me.user.id })
        .onConflictDoNothing()
      break
  }
  await Promise.all([me.user.id, target.id].map((id) => publishUser(id, { type: 'friends' })))
  const [summary] = await userSummaries(me.db, [target.id])
  return kit.json<{ user: UserSummary; state: 'friends' | 'outgoing' }>({
    user: summary!,
    state: outcome === 'accept' || outcome === 'already-friends' ? 'friends' : 'outgoing',
  })
}
