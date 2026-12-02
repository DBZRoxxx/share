import type { ErrorResponse } from '@share/shared'
import { canManageClass, memberClassesSchema } from '@share/shared/permissions'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { portalMemberClasses } from '@/db/schema'
import { forbidden, readBody, requirePortal } from '@/lib/portals/access'
import { canManageClasses } from '@/lib/portals/permissions'
import { memberOf } from '@/lib/portals/store'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; uid: string }> }

const missing = () =>
  kit.json<ErrorResponse>({ error: 'Membro não encontrado.', code: 'not_found' }, 404)

/**
 * Gives a member Classes (`add`) and takes others away (`remove`). Only Classes
 * below the caller's top Class; @todos is everyone's and not assigned.
 */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, uid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canManageClasses)
  if (ctx instanceof Response) return ctx
  if (!z.string().uuid().safeParse(uid).success) return missing()
  const body = await readBody(request, memberClassesSchema, kit.CORS)
  if (body instanceof Response) return body
  const member = await memberOf(ctx.db, ctx.portal, ctx.authz, uid)
  if (!member || member.pending) return missing()

  const ids = [...new Set([...body.add, ...body.remove])]
  for (const id of ids) {
    const cls = ctx.authz.classes.find((c) => c.id === id)
    if (!cls || cls.isDefault) {
      return kit.json<ErrorResponse>({ error: 'Classe não encontrada.', code: 'not_found' }, 404)
    }
    if (!canManageClass(ctx.membership!, cls)) {
      return forbidden(kit.CORS, 'Você só pode dar classes abaixo da sua classe mais alta.')
    }
  }
  const add = body.add.filter((id) => !body.remove.includes(id))
  const ops = [
    ...(body.remove.length
      ? [
          ctx.db
            .delete(portalMemberClasses)
            .where(
              and(
                eq(portalMemberClasses.portalId, ctx.portal.id),
                eq(portalMemberClasses.userId, uid),
                inArray(portalMemberClasses.classId, body.remove),
              ),
            ),
        ]
      : []),
    ...(add.length
      ? [
          ctx.db
            .insert(portalMemberClasses)
            .values(add.map((classId) => ({ portalId: ctx.portal.id, userId: uid, classId })))
            .onConflictDoNothing(),
        ]
      : []),
  ]
  if (ops.length) await ctx.db.batch(ops as [(typeof ops)[number], ...typeof ops])
  await publishPortal(ctx.portal.id, { type: 'members' })
  // What they may do (and see) changed.
  await publishUser(uid, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
