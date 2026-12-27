import type { ErrorResponse } from '@share/shared'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { portalBans, portalMembers } from '@/db/schema'
import { forbidden, requirePortal } from '@/lib/portals/access'
import { forgetMemberPortals } from '@/lib/portals/member-cache'
import { canBanMember, canManageBans } from '@/lib/portals/permissions'
import { memberOf } from '@/lib/portals/store'
import { removeFromPortalVoice } from '@/lib/portals/voice-moderation'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT, DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; uid: string }> }

const missing = () =>
  kit.json<ErrorResponse>({ error: 'Membro não encontrado.', code: 'not_found' }, 404)

async function target(request: Request, params: Params['params']) {
  const { pid, uid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canManageBans)
  if (ctx instanceof Response) return ctx
  if (!z.string().uuid().safeParse(uid).success) return missing()
  return { ...ctx, uid }
}

/** Bans a member: out of the Portal and its calls, and no invite lets them back in. */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  const { db, portal, uid } = ctx
  const member = await memberOf(db, portal, ctx.authz, uid)
  if (!member) return missing()
  if (!canBanMember(ctx.membership, member)) {
    return forbidden(kit.CORS, 'Você só pode banir membros abaixo da sua classe mais alta.')
  }
  await db.batch([
    db
      .insert(portalBans)
      .values({ portalId: portal.id, userId: uid, bannedBy: ctx.user.id })
      .onConflictDoNothing(),
    db
      .delete(portalMembers)
      .where(and(eq(portalMembers.portalId, portal.id), eq(portalMembers.userId, uid))),
  ])
  await forgetMemberPortals([uid])
  await removeFromPortalVoice(db, portal.id, uid)
  await publishPortal(portal.id, { type: 'members' })
  await publishUser(uid, { type: 'portals' })
  return new Response(null, { status: 204, headers: kit.CORS })
}

/** Lifts a ban: the person may join again with an invite. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await target(request, params)
  if (ctx instanceof Response) return ctx
  await ctx.db
    .delete(portalBans)
    .where(and(eq(portalBans.portalId, ctx.portal.id), eq(portalBans.userId, ctx.uid)))
  return new Response(null, { status: 204, headers: kit.CORS })
}
