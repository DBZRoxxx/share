import { and, eq } from 'drizzle-orm'
import { portalMembers } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { forgetMemberPortals } from '@/lib/portals/member-cache'
import { canLeave } from '@/lib/portals/permissions'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Leaves the Portal (or withdraws a request to join). The owner cannot leave. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canLeave)
  if (ctx instanceof Response) return ctx
  await ctx.db
    .delete(portalMembers)
    .where(and(eq(portalMembers.portalId, ctx.portal.id), eq(portalMembers.userId, ctx.user.id)))
  await forgetMemberPortals([ctx.user.id])
  await publishPortal(ctx.portal.id, { type: 'members' })
  await publishUser(ctx.user.id, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
