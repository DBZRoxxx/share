import type { ErrorResponse } from '@share/shared'
import { has, P } from '@share/shared/permissions'
import type { VoiceTokenResponse } from '@share/shared/portal'
import { TABLE_TAG_ATTR, type TableTag } from '@share/shared/table'
import { AccessToken } from 'livekit-server-sdk'
import { tableMembers } from '@/db/schema'
import { inRoom } from '@/lib/livekit'
import { takeVoicePass } from '@/lib/portals/voice-moderation'
import { seatOf } from '@/lib/tables/store'
import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { publishVoice } from '@/lib/portals/publish'
import { routeKit } from '@/lib/route-kit'
import { resolveTokenIdentity } from '@/lib/token-identity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS
const TOKEN_TTL = '6h'

type Params = { params: Promise<{ cid: string }> }

/**
 * A LiveKit token for a voice channel, for members only. The identity is the
 * account, so the room chat and music routes (which trust the token) attribute
 * everything to the right person.
 *
 * `?refresh=1` renews the token of someone already in the channel; only a join
 * tells the Portal that someone entered.
 *
 * Someone moved to a channel they may not enter gets one token with the pass
 * the move left, and renews it only while still in the call.
 */
export async function POST(request: Request, { params }: Params) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    return kit.json<ErrorResponse>({ error: 'Servidor não configurado' }, 500)
  }
  const limited = kit.limit(request)
  if (limited) return limited
  const refresh = new URL(request.url).searchParams.get('refresh') === '1'
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, {
    dm: true,
    guest: async (channel, userId) =>
      !!channel.roomId &&
      (refresh ? inRoom(channel.roomId, userId) : takeVoicePass(channel.id, userId)),
  })
  if (ctx instanceof Response) return ctx
  const roomId = ctx.channel.roomId
  if (ctx.channel.kind === 'text' || !roomId) {
    return kit.json<ErrorResponse>({ error: 'Este canal não é de voz.' }, 400)
  }
  // Conectar to join at all; without Falar they only listen (and write).
  if (ctx.kind === 'portal' && !has(ctx.perms, P.CONNECT)) {
    return kit.json<ErrorResponse>(
      { error: 'Você não pode entrar neste canal.', code: 'forbidden' },
      403,
    )
  }
  const speak = ctx.kind !== 'portal' || has(ctx.perms, P.SPEAK)

  // At a mesa the tag decides: spectators watch and write, without mic or camera.
  let tag: TableTag | null = null
  if (ctx.kind === 'portal' && ctx.channel.kind === 'table') {
    await ctx.db
      .insert(tableMembers)
      .values({ channelId: ctx.channel.id, userId: ctx.user.id })
      .onConflictDoNothing()
    tag = (await seatOf(ctx.db, ctx.channel.id, ctx.user.id))?.tag ?? 'espectador'
  }

  const who = resolveTokenIdentity(
    {
      userId: ctx.user.id,
      nickname: ctx.user.nickname,
      avatarUrl: ctx.user.avatarUrl,
      status: ctx.user.status,
    },
    { identity: ctx.user.id, name: ctx.user.nickname },
    false,
  )
  if (!who.ok) return kit.json<ErrorResponse>({ error: who.error }, who.status)

  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity: who.identity,
    name: who.name,
    ttl: TOKEN_TTL,
    ...(who.metadata && { metadata: who.metadata }),
    ...(tag && { attributes: { [TABLE_TAG_ATTR]: tag } }),
  })
  at.addGrant({
    room: roomId,
    roomJoin: true,
    canPublish: speak && tag !== 'espectador',
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
  })

  if (!refresh) void publishVoice(ctx)
  return kit.json<VoiceTokenResponse>({ token: await at.toJwt(), url: LIVEKIT_URL, roomId })
}
