import type { ErrorResponse } from '@share/shared'
import {
  canGrant,
  canManageClass,
  classUpdateSchema,
  type PortalClass,
} from '@share/shared/permissions'
import { and, eq } from 'drizzle-orm'
import { portalClasses } from '@/db/schema'
import { forbidden, readBody, requirePortal } from '@/lib/portals/access'
import { toClass } from '@/lib/portals/classes'
import { canManageClasses } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; clid: string }> }

const missing = () =>
  kit.json<ErrorResponse>({ error: 'Classe não encontrada.', code: 'not_found' }, 404)

/** The Class, if the caller may change it (only those below their top Class). */
async function target(request: Request, params: Params['params']) {
  const { pid, clid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canManageClasses)
  if (ctx instanceof Response) return ctx
  const cls = ctx.authz.classes.find((c) => c.id === clid)
  if (!cls) return missing()
  if (!canManageClass(ctx.membership!, cls)) {
    return forbidden(kit.CORS, 'Você só pode mudar classes abaixo da sua classe mais alta.')
  }
  return { ...ctx, cls }
}

/** Name, color, separate display and permissions. @todos only changes its permissions. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, classUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  if (ctx.cls.isDefault && (body.name !== undefined || body.color !== undefined || body.hoist)) {
    return kit.json<ErrorResponse>({ error: 'Em @todos só as permissões mudam.' }, 400)
  }
  if (
    body.permissions !== undefined &&
    !canGrant(ctx.membership!.permissions, ctx.cls.permissions, body.permissions)
  ) {
    return forbidden(kit.CORS, 'Você não pode dar ou tirar permissões que não tem.')
  }
  const [row] = await ctx.db
    .update(portalClasses)
    .set(body)
    .where(and(eq(portalClasses.id, ctx.cls.id), eq(portalClasses.portalId, ctx.portal.id)))
    .returning()
  void publishPortal(ctx.portal.id, { type: 'members' })
  return row ? kit.json<PortalClass>(toClass(row)) : missing()
}

/** Deletes a Class; its members just lose it, channels lose its overrides. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  if (ctx.cls.isDefault) {
    return kit.json<ErrorResponse>({ error: '@todos não pode ser apagada.' }, 400)
  }
  await ctx.db
    .delete(portalClasses)
    .where(and(eq(portalClasses.id, ctx.cls.id), eq(portalClasses.portalId, ctx.portal.id)))
  void publishPortal(ctx.portal.id, { type: 'members' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
