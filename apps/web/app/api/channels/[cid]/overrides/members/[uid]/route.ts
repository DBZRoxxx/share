import type { ErrorResponse } from '@share/shared'
import { canGrant, canOverrideMember, overrideSchema } from '@share/shared/permissions'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { channelMemberOverrides } from '@/db/schema'
import { forbidden, readBody, requireChannel } from '@/lib/portals/access'
import { canManageChannels } from '@/lib/portals/permissions'
import { memberOf } from '@/lib/portals/store'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; uid: string }> }

const missing = (error: string) => kit.json<ErrorResponse>({ error, code: 'not_found' }, 404)

/**
 * Sets what one member is allowed and denied in a channel (both 0 removes the
 * override). Needs Gerenciar canais; only members below the caller's top Class,
 * or the caller; and only bits the caller has in the channel.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, uid } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') return missing('Canal não encontrado.')
  if (!z.string().uuid().safeParse(uid).success) return missing('Membro não encontrado.')
  const body = await readBody(request, overrideSchema, kit.CORS)
  if (body instanceof Response) return body
  const member = await memberOf(ctx.db, ctx.portal, ctx.authz, uid)
  if (!member || member.pending) return missing('Membro não encontrado.')
  if (!canOverrideMember(ctx.membership!, member)) {
    return forbidden(kit.CORS, 'Você só pode mudar membros abaixo da sua classe mais alta.')
  }
  const old = ctx.overrides.members.find((o) => o.userId === uid) ?? { allow: 0, deny: 0 }
  if (!canGrant(ctx.perms, old.allow, body.allow) || !canGrant(ctx.perms, old.deny, body.deny)) {
    return forbidden(kit.CORS, 'Você não pode mexer em permissões que não tem neste canal.')
  }
  if (!body.allow && !body.deny) {
    await ctx.db
      .delete(channelMemberOverrides)
      .where(
        and(
          eq(channelMemberOverrides.channelId, ctx.channel.id),
          eq(channelMemberOverrides.userId, uid),
        ),
      )
  } else {
    const set = { allow: body.allow, deny: body.deny }
    await ctx.db
      .insert(channelMemberOverrides)
      .values({ channelId: ctx.channel.id, portalId: ctx.portal.id, userId: uid, ...set })
      .onConflictDoUpdate({
        target: [channelMemberOverrides.channelId, channelMemberOverrides.userId],
        set,
      })
  }
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
