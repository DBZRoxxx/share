import {
  isRoomId,
  ownerKeySchema,
  type ClaimRoomsResponse,
  type ErrorResponse,
} from '@share/shared'
import { z } from 'zod'
import { requireUser } from '@/lib/auth/require-user'
import { getRedis } from '@/lib/chat-db'
import { claimableRooms } from '@/lib/claim-rooms'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'
import { getRoomAccess, ownerKeyFor, transferOwner } from '@/lib/room-access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('POST')
const rateLimit = createRateLimiter({ limit: 5, windowMs: 60_000 })
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

const bodySchema = z.object({
  legacyIdentity: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/),
  rooms: z
    .array(z.object({ roomId: z.string().refine(isRoomId), ownerKey: ownerKeySchema }))
    .max(40),
})

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/**
 * After the first sign-in the app moves the rooms it created before accounts
 * existed to the account, so the owner keeps managing their passwords.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) return json<ErrorResponse>({ error: 'Requisição inválida' }, 400)

  const redis = getRedis()
  if (!redis || !parsed.data.rooms.length) return json<ClaimRoomsResponse>({ rooms: [] })

  try {
    const { legacyIdentity, rooms } = parsed.data
    const owners = new Map<string, string | null>()
    await Promise.all(
      rooms.map(async ({ roomId }) => {
        owners.set(roomId, (await getRoomAccess(redis, roomId)).owner)
      }),
    )
    const claimed = claimableRooms(rooms, owners, legacyIdentity)
    await Promise.all(claimed.map((roomId) => transferOwner(redis, roomId, me.user.id)))
    return json<ClaimRoomsResponse>({
      rooms: claimed.map((roomId) => ({ roomId, ownerKey: ownerKeyFor(roomId, me.user.id) })),
    })
  } catch (error) {
    console.error('claim rooms failed', error)
    return json<ErrorResponse>({ error: 'Servidor indisponível, tente de novo.' }, 503)
  }
}
