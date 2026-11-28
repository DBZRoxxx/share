import type { ErrorResponse } from '@share/shared'
import { memberUpdateSchema } from '@share/shared/portal'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { portalMembers } from '@/db/schema'
import { forbidden, readBody, requirePortal } from '@/lib/portals/access'
import { canChangeRole, canRemove, canView } from '@/lib/portals/permissions'
import { memberOf } from '@/lib/portals/store'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; uid: string }> }

const missing = () =>
  kit.json<ErrorResponse>({ error: 'Membro não encontrado.', code: 'not_found' }, 404)

async function target(request: Request, params: Params['params']) {
  const { pid, uid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  if (!z.string().uuid().safeParse(uid).success) return missing()
  const member = await memberOf(ctx.db, ctx.portal, uid)
  if (!member) return missing()
  return { ...ctx, member }
}

/** Promotes to or demotes from admin. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  if (!canChangeRole(ctx.membership, ctx.member)) return forbidden(kit.CORS)
  const body = await readBody(request, memberUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  await ctx.db
    .update(portalMembers)
    .set({ role: body.role })
    .where(
      and(eq(portalMembers.portalId, ctx.portal.id), eq(portalMembers.userId, ctx.member.userId)),
    )
  await publishPortal(ctx.portal.id, { type: 'members' })
  // Their own role changed: what they may do in the app changes too.
  await publishUser(ctx.member.userId, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}

/** Removes someone from the Portal, or refuses their request to join. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  if (!canRemove(ctx.membership, ctx.member)) return forbidden(kit.CORS)
  await ctx.db
    .delete(portalMembers)
    .where(
      and(eq(portalMembers.portalId, ctx.portal.id), eq(portalMembers.userId, ctx.member.userId)),
    )
  await publishPortal(ctx.portal.id, { type: 'members' })
  await publishUser(ctx.member.userId, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
