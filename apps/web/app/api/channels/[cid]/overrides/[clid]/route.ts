import type { ErrorResponse } from '@share/shared'
import { canGrant, canManageClass, overrideSchema } from '@share/shared/permissions'
import { and, eq } from 'drizzle-orm'
import { channelOverrides } from '@/db/schema'
import { forbidden, readBody, requireChannel } from '@/lib/portals/access'
import { canManageChannels } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; clid: string }> }

const missing = (error: string) => kit.json<ErrorResponse>({ error, code: 'not_found' }, 404)

/**
 * Sets what a Class is allowed and denied in a channel (both 0 removes the
 * override). Needs Gerenciar canais; only Classes below the caller's top Class,
 * or @todos; and only bits the caller has in the channel.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, clid } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') return missing('Canal não encontrado.')
  const body = await readBody(request, overrideSchema, kit.CORS)
  if (body instanceof Response) return body
  const cls = ctx.authz.classes.find((c) => c.id === clid)
  if (!cls) return missing('Classe não encontrada.')
  if (!canManageClass(ctx.membership!, cls) && !cls.isDefault) {
    return forbidden(kit.CORS, 'Você só pode mudar classes abaixo da sua classe mais alta.')
  }
  const old = ctx.overrides.classes.find((o) => o.classId === clid) ?? { allow: 0, deny: 0 }
  if (!canGrant(ctx.perms, old.allow, body.allow) || !canGrant(ctx.perms, old.deny, body.deny)) {
    return forbidden(kit.CORS, 'Você não pode mexer em permissões que não tem neste canal.')
  }
  const where = and(
    eq(channelOverrides.channelId, ctx.channel.id),
    eq(channelOverrides.classId, clid),
  )
  if (!body.allow && !body.deny) {
    await ctx.db.delete(channelOverrides).where(where)
  } else {
    await ctx.db
      .insert(channelOverrides)
      .values({ channelId: ctx.channel.id, classId: clid, allow: body.allow, deny: body.deny })
      .onConflictDoUpdate({
        target: [channelOverrides.channelId, channelOverrides.classId],
        set: { allow: body.allow, deny: body.deny },
      })
  }
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
