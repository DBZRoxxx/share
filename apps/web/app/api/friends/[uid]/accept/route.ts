import type { ErrorResponse } from '@share/shared'
import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import { friendships } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { pair } from '@/lib/social/friendship'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ uid: string }> }

/** Accepts a request someone sent to the caller. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const uid = (await params).uid
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Pedido não encontrado.', code: 'not_found' }, 404)
  if (!z.string().uuid().safeParse(uid).success) return missing()
  const { userLow, userHigh } = pair(me.user.id, uid)
  const updated = await me.db
    .update(friendships)
    .set({ status: 'accepted', acceptedAt: new Date() })
    .where(
      and(
        eq(friendships.userLow, userLow),
        eq(friendships.userHigh, userHigh),
        eq(friendships.status, 'pending'),
        ne(friendships.requestedBy, me.user.id),
      ),
    )
    .returning({ userLow: friendships.userLow })
  if (!updated.length) return missing()
  await Promise.all([me.user.id, uid].map((id) => publishUser(id, { type: 'friends' })))
  return new Response(null, { status: 204, headers: kit.CORS })
}
