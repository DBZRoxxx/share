import { tokenRequestSchema, type ErrorResponse, type TokenResponse } from '@share/shared'
import { AccessToken } from 'livekit-server-sdk'
import { sessionFromRequest } from '@/lib/auth/session'
import { getRedis } from '@/lib/chat-db'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'
import {
  checkOwnerKey,
  checkRoomKey,
  claimOwner,
  getRoomAccess,
  ownerKeyFor,
  roomKeyFor,
  setRoomPassword,
  touchRoomAccess,
} from '@/lib/room-access'
import { isPortalRoom } from '@/lib/portals/voice-rooms'
import { claimRoomName } from '@/lib/room-store'
import {
  legacyIdentityAllowed,
  resolveTokenIdentity,
  type AccountState,
} from '@/lib/token-identity'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TOKEN_TTL = '6h'
const rateLimit = createRateLimiter({ limit: 30, windowMs: 60_000 })

const CORS = corsHeaders('POST')
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function POST(request: Request) {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    console.error('LiveKit env vars are missing')
    return json<ErrorResponse>({ error: 'Servidor não configurado' }, 500)
  }

  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }

  const parsed = tokenRequestSchema.safeParse(body)
  if (!parsed.success) {
    return json<ErrorResponse>(
      { error: parsed.error.issues[0]?.message ?? 'Requisição inválida' },
      400,
    )
  }

  const { roomId, roomName, create, password, roomKey, ownerKey } = parsed.data

  // Signed-in callers join as their account (see lib/token-identity).
  let account: AccountState
  try {
    const lookup = await sessionFromRequest(request)
    account =
      lookup.kind === 'user'
        ? {
            userId: lookup.user.id,
            nickname: lookup.user.nickname,
            avatarUrl: lookup.user.avatarUrl,
            status: lookup.user.status,
          }
        : lookup.kind
  } catch (error) {
    console.error('session lookup failed', error)
    account = 'unavailable'
  }
  const who = resolveTokenIdentity(account, parsed.data, legacyIdentityAllowed())
  if (!who.ok)
    return json<ErrorResponse>(
      { error: who.error, ...(who.code && { code: who.code }) },
      who.status,
    )
  const { identity, name, metadata } = who

  // Who may enter: private rooms need a room key (or the owner's key).
  const redis = getRedis()
  let access: {
    private: boolean
    owner: boolean
    roomKey: string | null
    ownerKey: string | null
  } = {
    private: false,
    owner: false,
    roomKey: null,
    ownerKey: null,
  }
  if (redis) {
    try {
      // Voice channels of Portais are only for members (/api/channels/<id>/token).
      if (await isPortalRoom(redis, roomId)) {
        return json<ErrorResponse>(
          { error: 'Esta sala é de um Portal. Entre pelo Portal.', code: 'forbidden' },
          403,
        )
      }
      const current = await getRoomAccess(redis, roomId)
      let owner = current.owner
      let isOwner = !!owner && owner === identity && checkOwnerKey(roomId, identity, ownerKey)
      if (create && !owner) {
        owner = await claimOwner(redis, roomId, identity)
        isOwner = owner === identity
      }
      let auth = current.auth
      if (isOwner && create && password && !auth) {
        const v = await setRoomPassword(redis, roomId, password)
        auth = v === null ? null : { salt: '', hash: '', v }
      }
      if (auth && !isOwner && !checkRoomKey(roomId, auth, roomKey)) {
        return json<ErrorResponse>(
          roomKey
            ? { error: 'A senha da sala mudou. Digite a nova senha.', code: 'password_invalid' }
            : { error: 'Esta sala é privada. Digite a senha.', code: 'password_required' },
          401,
        )
      }
      if (owner) void touchRoomAccess(redis, roomId).catch(() => undefined)
      access = {
        private: !!auth,
        owner: isOwner,
        roomKey: auth ? roomKeyFor(roomId, auth.v) : null,
        ownerKey: isOwner ? ownerKeyFor(roomId, identity) : null,
      }
    } catch (error) {
      // Can't tell whether the room is private: don't let anyone in.
      console.error('room access unavailable', error)
      return json<ErrorResponse>({ error: 'Servidor indisponível, tente de novo.' }, 503)
    }
  }

  const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name,
    ttl: TOKEN_TTL,
    ...(metadata && { metadata }),
  })
  at.addGrant({
    room: roomId,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
  })

  // The room name is a nicety: never fail a join because storage is down.
  const storedName = redis
    ? await claimRoomName(redis, roomId, roomName || undefined).catch((error: unknown) => {
        console.error('room name unavailable', error)
        return null
      })
    : null

  return json<TokenResponse>({
    token: await at.toJwt(),
    url: LIVEKIT_URL,
    roomName: storedName,
    ...access,
  })
}
