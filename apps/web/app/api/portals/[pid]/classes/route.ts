import type { ErrorResponse } from '@share/shared'
import {
  canGrant,
  classCreateSchema,
  PORTAL_CLASSES_MAX,
  type PortalClass,
} from '@share/shared/permissions'
import { portalClasses } from '@/db/schema'
import { forbidden, readBody, requirePortal } from '@/lib/portals/access'
import { toClass } from '@/lib/portals/classes'
import { canManageClasses } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Creates a Class at the bottom of the list. Needs Gerenciar classes. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canManageClasses)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, classCreateSchema, kit.CORS)
  if (body instanceof Response) return body
  const others = ctx.authz.classes.filter((c) => !c.isDefault)
  if (others.length >= PORTAL_CLASSES_MAX) {
    return kit.json<ErrorResponse>(
      { error: `Um Portal tem no máximo ${PORTAL_CLASSES_MAX} classes.`, code: 'too_many_classes' },
      409,
    )
  }
  if (!canGrant(ctx.membership!.permissions, 0, body.permissions)) {
    return forbidden(kit.CORS, 'Você não pode dar permissões que não tem.')
  }
  const [row] = await ctx.db
    .insert(portalClasses)
    .values({
      portalId: ctx.portal.id,
      name: body.name,
      color: body.color,
      hoist: body.hoist,
      permissions: body.permissions,
      position: others.reduce((max, c) => Math.max(max, c.position + 1), 0),
    })
    .returning()
  void publishPortal(ctx.portal.id, { type: 'members' })
  return kit.json<PortalClass>(toClass(row!), 201)
}
