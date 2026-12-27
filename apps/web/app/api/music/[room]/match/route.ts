import { type ErrorResponse } from '@share/shared'
import { musicMatchRequestSchema, type MusicMatchResponse } from '@share/shared/music'
import { getRedis } from '@/lib/chat-db'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'
import { verifyRoomToken } from '@/lib/room-auth'
import { matchTracks, redisMatchCache } from '@/lib/youtube-match'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const CORS = corsHeaders('POST')
const rateLimit = createRateLimiter({ limit: 40, windowMs: 60_000 })

type Params = { params: Promise<{ room: string }> }

const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** The YouTube videos for the Spotify songs about to play in the room. */
export async function POST(request: Request, { params }: Params) {
  const key = process.env.YOUTUBE_API_KEY
  if (!key) return json<ErrorResponse>({ error: 'Música não configurada no servidor' }, 503)
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const caller = await verifyRoomToken(request, (await params).room, CORS)
  if (caller instanceof Response) return caller

  const body = musicMatchRequestSchema.safeParse(await request.json().catch(() => null))
  if (!body.success) return json<ErrorResponse>({ error: 'Pedido inválido' }, 400)

  try {
    const redis = getRedis()
    const matches = await matchTracks(
      body.data.songs.map((s) => ({
        id: s.spotifyId ?? null,
        title: s.title,
        artists: s.channel,
        durationS: s.durationS,
      })),
      { key, cache: redis && redisMatchCache(redis) },
    )
    return json<MusicMatchResponse>({ matches })
  } catch (error) {
    console.error('[music] match failed', error)
    return json<ErrorResponse>({ error: 'Não foi possível consultar o YouTube agora' }, 502)
  }
}
