import type { ErrorResponse } from '@share/shared'
import { classOrderSchema, validClassReorder } from '@share/shared/permissions'
import { and, eq } from 'drizzle-orm'
import { portalClasses } from '@/db/schema'
import { readBody, requirePortal } from '@/lib/portals/access'
import { canManageClasses } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/**
 * Body: every Class id but @todos, top first. Classes at or above the caller's
 * top Class stay where they are. Needs Gerenciar classes.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canManageClasses)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, classOrderSchema, kit.CORS)
  if (body instanceof Response) return body

  const current = ctx.authz.classes.filter((c) => !c.isDefault)
  if (!validClassReorder(current, body.ids, ctx.membership!)) {
    return kit.json<ErrorResponse>(
      { error: 'Não deu para reordenar. A lista mudou ou inclui classes acima da sua.' },
      409,
    )
  }
  const updates = body.ids.map((id, position) =>
    ctx.db
      .update(portalClasses)
      .set({ position })
      .where(and(eq(portalClasses.id, id), eq(portalClasses.portalId, ctx.portal.id))),
  )
  if (updates.length) {
    await ctx.db.batch(updates as [(typeof updates)[number], ...typeof updates])
  }
  void publishPortal(ctx.portal.id, { type: 'members' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
