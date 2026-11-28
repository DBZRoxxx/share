import type { ErrorResponse } from '@share/shared'
import type { VoiceTokenResponse } from '@share/shared/portal'
import { AccessToken } from 'livekit-server-sdk'
import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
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
 */
export async function POST(request: Request, { params }: Params) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    return kit.json<ErrorResponse>({ error: 'Servidor não configurado' }, 500)
  }
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const roomId = ctx.channel.roomId
  if (ctx.channel.kind !== 'voice' || !roomId) {
    return kit.json<ErrorResponse>({ error: 'Este canal não é de voz.' }, 400)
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
  })
  at.addGrant({
    room: roomId,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
  })

  if (new URL(request.url).searchParams.get('refresh') !== '1') {
    void publishPortal(ctx.portal.id, { type: 'voice', channelId: ctx.channel.id })
  }
  return kit.json<VoiceTokenResponse>({ token: await at.toJwt(), url: LIVEKIT_URL, roomId })
}
