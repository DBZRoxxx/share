import type { ErrorResponse } from '@share/shared'
import type { UserCard } from '@share/shared/social'
import { eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { portals, users } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { routeKit } from '@/lib/route-kit'
import { canWhisper, friendState } from '@/lib/social/friendship'
import { mutualPortalIds, pairFacts, userSummaries } from '@/lib/social/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ uid: string }> }

/** Someone's profile card, as the caller sees it. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const uid = (await params).uid
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Pessoa não encontrada.', code: 'user_not_found' }, 404)
  if (!z.string().uuid().safeParse(uid).success) return missing()

  const [[row], [summary], facts, mutual] = await Promise.all([
    me.db
      .select({ bio: users.bio, statusMessage: users.statusMessage, createdAt: users.createdAt })
      .from(users)
      .where(eq(users.id, uid))
      .limit(1),
    userSummaries(me.db, [uid]),
    pairFacts(me.db, me.user.id, uid),
    uid === me.user.id ? Promise.resolve([]) : mutualPortalIds(me.db, me.user.id, uid),
  ])
  if (!row || !summary) return missing()
  const mutualPortals = mutual.length
    ? await me.db
        .select({
          id: portals.id,
          name: portals.name,
          iconUrl: portals.iconUrl,
          iconHue: portals.iconHue,
        })
        .from(portals)
        .where(inArray(portals.id, mutual))
    : []
  const blockedEither = facts.iBlocked || facts.blockedMe
  return kit.json<UserCard>({
    ...summary,
    // Someone who blocked the caller looks offline to them.
    presence: facts.blockedMe ? { status: 'offline', activity: null } : summary.presence,
    bio: row.bio,
    statusMessage: facts.blockedMe ? '' : row.statusMessage,
    friend: uid === me.user.id ? 'none' : friendState(me.user.id, facts),
    mutualPortals,
    canWhisper:
      uid !== me.user.id &&
      canWhisper({
        friends: facts.row?.status === 'accepted',
        sharePortal: mutual.length > 0,
        blocked: blockedEither,
      }),
    memberSince: row.createdAt.toISOString(),
  })
}
