import type { ErrorResponse } from '@share/shared'
import { isInviteCode } from '@share/shared/portal'
import { and, eq, isNull } from 'drizzle-orm'
import { portalInvites } from '@/db/schema'
import { forbidden, requirePortal } from '@/lib/portals/access'
import { canRevokeInvite, canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; code: string }> }

/** Revokes an invite: admins any of them, others the ones they made. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, code } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Convite não encontrado.', code: 'not_found' }, 404)
  if (!isInviteCode(code)) return missing()
  const [invite] = await ctx.db
    .select({ createdBy: portalInvites.createdBy })
    .from(portalInvites)
    .where(and(eq(portalInvites.code, code), eq(portalInvites.portalId, ctx.portal.id)))
    .limit(1)
  if (!invite) return missing()
  if (!canRevokeInvite(ctx.membership, invite.createdBy)) return forbidden(kit.CORS)
  await ctx.db
    .update(portalInvites)
    .set({ revokedAt: new Date() })
    .where(and(eq(portalInvites.code, code), isNull(portalInvites.revokedAt)))
  return new Response(null, { status: 204, headers: kit.CORS })
}
