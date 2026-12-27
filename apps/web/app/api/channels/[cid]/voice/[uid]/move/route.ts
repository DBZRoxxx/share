import type { ErrorResponse } from '@share/shared'
import { has, NO_OVERRIDES, P } from '@share/shared/permissions'
import { voiceMoveSchema } from '@share/shared/portal'
import { and, eq } from 'drizzle-orm'
import { channels } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { inRoom } from '@/lib/livekit'
import { forbidden, readBody, requireChannel } from '@/lib/portals/access'
import { toChannel } from '@/lib/portals/channels'
import { channelPermsOf, overridesOf } from '@/lib/portals/classes'
import { canMoveMembers } from '@/lib/portals/permissions'
import { memberOf } from '@/lib/portals/store'
import { grantVoicePass } from '@/lib/portals/voice-moderation'
import { getRealtime, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; uid: string }> }

const missing = (error: string) => kit.json<ErrorResponse>({ error, code: 'not_found' }, 404)

/**
 * Moves someone in this voice channel to another one: their app is told and
 * switches calls. Needs Mover membros, and entering the other channel oneself.
 * A person who may not enter it is let in for this call only, except at a
 * mesa they do not see (its sheets and maps need real access).
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, uid } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canMoveMembers)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') return missing('Canal não encontrado.')
  const body = await readBody(request, voiceMoveSchema, kit.CORS)
  if (body instanceof Response) return body

  const [[to], overrides] = await Promise.all([
    ctx.db
      .select()
      .from(channels)
      .where(and(eq(channels.id, body.toChannelId), eq(channels.portalId, ctx.portal.id)))
      .limit(1),
    overridesOf(ctx.db, [body.toChannelId]).then((m) => m.get(body.toChannelId) ?? NO_OVERRIDES),
  ])
  const mine = channelPermsOf(ctx.authz, ctx.membership!, overrides)
  if (!to?.roomId || to.id === ctx.channel.id || !has(mine, P.VIEW_CHANNELS)) {
    return missing('Canal não encontrado.')
  }
  if (!has(mine, P.CONNECT)) {
    return forbidden(kit.CORS, 'Você só pode mover pessoas para canais em que pode entrar.')
  }
  if (!ctx.channel.roomId || !(await inRoom(ctx.channel.roomId, uid))) {
    return missing('Essa pessoa não está mais neste canal.')
  }
  const member = await memberOf(ctx.db, ctx.portal, ctx.authz, uid)
  if (!member || member.pending) return missing('Membro não encontrado.')

  let theirs = channelPermsOf(ctx.authz, member, overrides)
  if (to.kind === 'table' && !has(theirs, P.VIEW_CHANNELS)) {
    return forbidden(
      kit.CORS,
      'Essa pessoa não vê esta mesa. Libere o acesso nas permissões da mesa antes de movê-la.',
    )
  }
  const redis = getRedis()
  if (!getRealtime() || !redis) {
    return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
  }
  if (!has(theirs, P.CONNECT)) {
    await grantVoicePass(redis, to.id, uid)
    theirs |= P.VIEW_CHANNELS | P.CONNECT | (member.permissions & P.SPEAK)
  }
  await publishUser(uid, {
    type: 'voice-move',
    portalId: ctx.portal.id,
    from: ctx.channel.id,
    channel: toChannel(to, theirs, ctx.authz, overrides),
    by: ctx.user.nickname,
    ts: Date.now(),
  })
  return new Response(null, { status: 204, headers: kit.CORS })
}
