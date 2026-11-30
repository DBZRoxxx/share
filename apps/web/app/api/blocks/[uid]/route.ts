import type { ErrorResponse } from '@share/shared'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { blocks, friendships } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { pair } from '@/lib/social/friendship'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST, DELETE', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ uid: string }> }

async function target(request: Request, params: Params['params']) {
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const uid = (await params).uid
  if (!z.string().uuid().safeParse(uid).success || uid === me.user.id) {
    return kit.json<ErrorResponse>({ error: 'Pessoa não encontrada.', code: 'user_not_found' }, 404)
  }
  return { ...me, uid }
}

/**
 * Blocks someone: ends the companheiro link or request, and stops Sussurros
 * and requests between the two. They are not told.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  const { userLow, userHigh } = pair(ctx.user.id, ctx.uid)
  await ctx.db.batch([
    ctx.db
      .insert(blocks)
      .values({ blockerId: ctx.user.id, blockedId: ctx.uid })
      .onConflictDoNothing(),
    ctx.db
      .delete(friendships)
      .where(and(eq(friendships.userLow, userLow), eq(friendships.userHigh, userHigh))),
  ])
  await Promise.all([ctx.user.id, ctx.uid].map((id) => publishUser(id, { type: 'friends' })))
  return new Response(null, { status: 204, headers: kit.CORS })
}

export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  await ctx.db
    .delete(blocks)
    .where(and(eq(blocks.blockerId, ctx.user.id), eq(blocks.blockedId, ctx.uid)))
  await publishUser(ctx.user.id, { type: 'friends' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
