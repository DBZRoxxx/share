import { type ErrorResponse } from '@share/shared'
import {
  MUSIC_CHANNEL_MAX,
  MUSIC_MATCH_BATCH,
  MUSIC_TITLE_MAX,
  musicListMax,
  parseMusicLink,
  type MusicEntry,
  type MusicResolveResponse,
  type SpotifyLink,
} from '@share/shared/music'
import { getRedis } from '@/lib/chat-db'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'
import { verifyRoomToken } from '@/lib/room-auth'
import { fetchSpotify } from '@/lib/spotify'
import { resolveLink } from '@/lib/youtube'
import { matchTracks, redisMatchCache } from '@/lib/youtube-match'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const CORS = corsHeaders('GET')
// Each call spends YouTube quota: keep a single client from burning it.
const rateLimit = createRateLimiter({ limit: 30, windowMs: 60_000 })

type Params = { params: Promise<{ room: string }> }

const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/**
 * A Spotify link's songs. Only the first ones get their video here; the app
 * asks for the others (../match) when their turn is near.
 */
async function resolveSpotify(key: string, link: SpotifyLink, max: number) {
  let content
  try {
    content = await fetchSpotify(link, max)
  } catch (error) {
    console.error('[music] spotify read failed', error)
    return json<ErrorResponse>({ error: 'Não foi possível consultar o Spotify agora' }, 502)
  }
  if (!content?.tracks.length) {
    return json<ErrorResponse>(
      { error: 'Não encontrado no Spotify. Se for uma playlist, ela precisa ser pública.' },
      404,
    )
  }
  // Cut to what the queue holds, so the app asks for the same names later.
  const tracks = content.tracks.map((t) => ({
    ...t,
    title: t.title.slice(0, MUSIC_TITLE_MAX),
    artists: t.artists.slice(0, MUSIC_CHANNEL_MAX),
  }))
  const redis = getRedis()
  const matches = await matchTracks(tracks.slice(0, MUSIC_MATCH_BATCH), {
    key,
    cache: redis && redisMatchCache(redis),
  })
  if (tracks.length === 1 && matches[0]?.status === 'retry') {
    return json<ErrorResponse>({ error: 'Não foi possível consultar o YouTube agora' }, 502)
  }
  const items = tracks.flatMap((t, i): MusicEntry[] => {
    const match = matches[i]
    if (match?.status === 'found') return [match.video]
    if (match?.status === 'missing') return []
    return [
      {
        title: t.title,
        channel: t.artists,
        durationS: t.durationS,
        ...(t.id ? { spotifyId: t.id } : {}),
      },
    ]
  })
  if (!items.length) {
    return json<ErrorResponse>({ error: 'Não achamos essa música no YouTube para tocar' }, 404)
  }
  return json<MusicResolveResponse>({
    items,
    skipped: tracks.length - items.length,
    source: 'spotify',
    ...(content.title ? { playlistTitle: content.title.slice(0, MUSIC_TITLE_MAX) } : {}),
    ...(content.truncated ? { truncated: true } : {}),
  })
}

/** Titles and durations for what a YouTube or Spotify link adds to the room's queue. */
export async function GET(request: Request, { params }: Params) {
  const key = process.env.YOUTUBE_API_KEY
  if (!key) {
    console.error('YOUTUBE_API_KEY is missing')
    return json<ErrorResponse>({ error: 'Música não configurada no servidor' }, 503)
  }
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const caller = await verifyRoomToken(request, (await params).room, CORS)
  if (caller instanceof Response) return caller

  const query = new URL(request.url).searchParams
  const max = musicListMax(query.get('max'))
  const link = parseMusicLink(query.get('url') ?? '')
  if (!link)
    return json<ErrorResponse>({ error: 'Isso não parece um link do YouTube ou do Spotify' }, 400)

  try {
    if (link.source === 'spotify') return await resolveSpotify(key, link, max)
    const res = await resolveLink(key, link, fetch, max)
    if (!res.items.length) {
      return json<ErrorResponse>(
        {
          error: res.skipped
            ? 'Esse vídeo não pode ser tocado fora do YouTube'
            : 'Vídeo ou playlist não encontrado',
        },
        404,
      )
    }
    return json<MusicResolveResponse>(res)
  } catch (error) {
    console.error('[music] resolve failed', error)
    return json<ErrorResponse>({ error: 'Não foi possível consultar o YouTube agora' }, 502)
  }
}
