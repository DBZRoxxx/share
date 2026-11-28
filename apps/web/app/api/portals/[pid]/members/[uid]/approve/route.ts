import type { ErrorResponse } from '@share/shared'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { portalMembers } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { canApprove } from '@/lib/portals/permissions'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; uid: string }> }

/** Accepts someone waiting to join. Admins only. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, uid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canApprove)
  if (ctx instanceof Response) return ctx
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Pedido não encontrado.', code: 'not_found' }, 404)
  if (!z.string().uuid().safeParse(uid).success) return missing()
  const updated = await ctx.db
    .update(portalMembers)
    .set({ pending: false, joinedAt: new Date() })
    .where(
      and(
        eq(portalMembers.portalId, ctx.portal.id),
        eq(portalMembers.userId, uid),
        eq(portalMembers.pending, true),
      ),
    )
    .returning({ userId: portalMembers.userId })
  if (!updated.length) return missing()
  await publishPortal(ctx.portal.id, { type: 'members' })
  await publishUser(uid, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
