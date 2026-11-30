import type { ErrorResponse } from '@share/shared'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { friendships } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { pair } from '@/lib/social/friendship'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ uid: string }> }

/** Declines or cancels a request, or removes a companheiro. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const uid = (await params).uid
  if (!z.string().uuid().safeParse(uid).success) {
    return kit.json<ErrorResponse>({ error: 'Pessoa não encontrada.', code: 'user_not_found' }, 404)
  }
  const { userLow, userHigh } = pair(me.user.id, uid)
  await me.db
    .delete(friendships)
    .where(and(eq(friendships.userLow, userLow), eq(friendships.userHigh, userHigh)))
  await Promise.all([me.user.id, uid].map((id) => publishUser(id, { type: 'friends' })))
  return new Response(null, { status: 204, headers: kit.CORS })
}
