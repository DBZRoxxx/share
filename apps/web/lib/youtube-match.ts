import {
  MUSIC_CHANNEL_MAX,
  MUSIC_TITLE_MAX,
  type MusicMatch,
  type MusicVideo,
} from '@share/shared/music'
import type { Redis } from '@upstash/redis'
import { createHash } from 'node:crypto'
import type { SpotifyTrack } from './spotify'
import { fetchVideos, youtubeGet } from './youtube'

/**
 * Finds the YouTube video for a few Spotify songs at a time. The search is the
 * one youtube.com itself uses (not an official API): it refuses us (403) for a
 * while after a few hundred searches in a row, which is why playlists are
 * matched as they play. Then we leave it alone and use the official search,
 * which allows only about 100 a day.
 */

type FetchFn = typeof fetch

export type Candidate = MusicVideo

/** Candidates kept per song, in case the best can't play outside YouTube. */
const KEEP = 3
const SEARCH_TIMEOUT_MS = 5000
/** How long to leave YouTube's search alone after it refused us. */
const BLOCKED_PAUSE_MS = 10 * 60_000

/* ------------------------------- Choosing ------------------------------- */

/** Versions nobody asked for, unless the song's own title says so. */
const VARIANTS = [
  /\b(live|ao vivo|en vivo|concert|tour|rehearsals?|performed by|performance|sessions?)\b/,
  /\b(cover|karaoke|instrumental|tribute|parody|reaction|react|tutorial|lesson)\b/,
  /\b(remix|mashup|nightcore|sped up|speed up|slowed|reverb|8d|bass boosted)\b/,
  /\b(traducao|legendado|legendada|traduzido|subtitulado|sub espanol)\b/,
  /\b(1 hour|10 hours|loop|full album|teaser|trailer)\b/,
]

/** A year outside a remaster usually dates a concert or a TV show. */
const DATED = /\b(19|20)\d{2}\b/
const REMASTER = /\bremaster/

function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The title without "(feat. …)", "[From …]" or "- Remastered 2011". */
function coreTitle(title: string): string {
  const extra = 'feat|ft|with|from|remaster|version|edit|mono|stereo|bonus|deluxe|\\d{4}'
  const core = title
    .replace(new RegExp(`[([][^)\\]]*\\b(?:${extra})[^)\\]]*[)\\]]`, 'gi'), ' ')
    .replace(new RegExp(`\\s[-–]\\s.*\\b(?:${extra}).*$`, 'i'), ' ')
  return normalize(core) || normalize(title)
}

/** How well a video stands for the song; null when it is likely another one. */
export function scoreCandidate(track: SpotifyTrack, video: Candidate): number | null {
  // Live streams have no duration.
  if (!video.durationS) return null
  const diff = Math.abs(video.durationS - track.durationS)
  if (diff > Math.max(60, track.durationS)) return null

  const videoTitle = normalize(video.title)
  const channel = normalize(video.channel)
  const videoWords = new Set(videoTitle.split(' '))
  const words = [...new Set(coreTitle(track.title).split(' '))]
  const overlap = words.filter((w) => videoWords.has(w)).length / words.length
  if (overlap < 0.5) return null

  const artists = track.artists.split(',').map(normalize).filter(Boolean)
  const compact = (s: string) => s.replaceAll(' ', '')
  // Without spaces, so "ArtistVEVO" counts.
  const owner = compact(channel.replace(/ topic$/, '')).replace(/(vevo|official)$/, '')
  const ownChannel = artists.some((a) => compact(a) === owner)
  const byArtist = artists.some((a) => compact(channel).includes(compact(a)))
  const namesArtist = artists.some((a) => ` ${videoTitle} `.includes(` ${a} `))
  if (!byArtist && !namesArtist && (overlap < 1 || diff > 3)) return null

  let score = overlap * 30
  score += diff <= 3 ? 40 : diff <= 7 ? 28 : diff <= 15 ? 15 : -Math.min(40, diff / 3)
  // A channel that only contains the name may be a fan's or a tribute band's.
  if (byArtist) score += ownChannel ? 20 : 8
  if (namesArtist) score += 8
  const original = normalize(track.title)
  if (DATED.test(videoTitle) && !DATED.test(original) && !REMASTER.test(videoTitle)) score -= 30
  for (const variant of VARIANTS) {
    const wanted = variant.test(original)
    if (variant.test(videoTitle) !== wanted) score -= wanted ? 15 : 45
  }
  return score
}

/** The acceptable videos, best first; ties keep YouTube's order. */
export function rankCandidates(track: SpotifyTrack, candidates: Candidate[]): Candidate[] {
  return candidates
    .flatMap((video) => {
      const score = scoreCandidate(track, video)
      return score === null ? [] : [{ video, score }]
    })
    .sort((a, b) => b.score - a.score)
    .map((c) => c.video)
}

/* ------------------------------- Searching ------------------------------ */

interface VideoRenderer {
  videoId?: string
  title?: { runs?: { text?: string }[] }
  ownerText?: { runs?: { text?: string }[] }
  lengthText?: { simpleText?: string }
}

/** `3:34` / `1:02:03` → seconds; 0 when missing (live streams). */
function parseClock(value: string | undefined): number {
  if (!value || !/^\d+(:\d{2}){1,2}$/.test(value)) return 0
  return value.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

function collectVideos(node: unknown, out: Candidate[]) {
  if (!node || typeof node !== 'object') return
  const v = (node as { videoRenderer?: VideoRenderer }).videoRenderer
  if (!v) {
    for (const child of Object.values(node)) collectVideos(child, out)
    return
  }
  const text = (t: VideoRenderer['title']) => t?.runs?.map((r) => r.text ?? '').join('') ?? ''
  if (v.videoId && /^[A-Za-z0-9_-]{11}$/.test(v.videoId)) {
    out.push({
      videoId: v.videoId,
      title: text(v.title),
      channel: text(v.ownerText),
      durationS: parseClock(v.lengthText?.simpleText),
    })
  }
}

export class SearchBlockedError extends Error {}

export async function searchVideos(query: string, fetchFn: FetchFn = fetch): Promise<Candidate[]> {
  const res = await fetchFn('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20261201.00.00', hl: 'en' } },
      query,
      // Videos only (no channels, playlists or films).
      params: 'EgIQAQ==',
    }),
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  })
  if (res.status === 403 || res.status === 429) {
    throw new SearchBlockedError(`YouTube search refused (${res.status})`)
  }
  if (!res.ok) throw new Error(`YouTube search ${res.status}`)
  const body = (await res.json()) as { contents?: unknown }
  if (!body.contents) throw new Error('YouTube search: unknown format')
  const out: Candidate[] = []
  collectVideos(body.contents, out)
  return out.slice(0, 12)
}

/** The official search, for when the other one refuses. Only ~100 a day. */
async function searchOfficial(key: string, query: string, fetchFn: FetchFn): Promise<Candidate[]> {
  const page = await youtubeGet<{ items?: { id?: { videoId?: string } }[] }>(
    key,
    'search',
    { part: 'id', type: 'video', videoEmbeddable: 'true', maxResults: '10', q: query },
    fetchFn,
  )
  const ids = (page?.items ?? []).flatMap((i) => i.id?.videoId ?? [])
  return (await fetchVideos(key, ids, fetchFn)).items
}

/* ------------------------------- Cache ---------------------------------- */

/** Which videos were found for each song, so one played again costs no search. */
export interface MatchCache {
  get(ids: string[]): Promise<Map<string, string[]>>
  set(found: Map<string, string[]>): Promise<void>
}

const CACHE_KEY = 'music:spotify:v2'
const CACHE_TTL_S = 30 * 86_400

/**
 * What the search depends on, and nothing else: whoever asks for a match sends
 * the names, so a made-up name can't change the video of the real song.
 */
function songKey(track: SpotifyTrack): string {
  return createHash('sha256')
    .update(JSON.stringify([track.title, track.artists, track.durationS]))
    .digest('base64url')
    .slice(0, 22)
}

/** One hash for everything: each request costs one read and at most two writes. */
export function redisMatchCache(redis: Redis): MatchCache {
  return {
    async get(ids) {
      const found = new Map<string, string[]>()
      if (!ids.length) return found
      // Without automatic deserialization the reply is an array in field order.
      const values = (await redis.hmget(CACHE_KEY, ...ids)) as unknown
      if (!Array.isArray(values)) return found
      ids.forEach((id, i) => {
        const value: unknown = values[i]
        if (typeof value === 'string' && value) found.set(id, value.split(','))
      })
      return found
    },
    async set(found) {
      if (!found.size) return
      const pipeline = redis.pipeline()
      pipeline.hset(
        CACHE_KEY,
        Object.fromEntries([...found].map(([id, videos]) => [id, videos.join(',')])),
      )
      // Only when it has none, so the hash does expire and never grows forever.
      pipeline.expire(CACHE_KEY, CACHE_TTL_S, 'NX')
      await pipeline.exec()
    },
  }
}

/* ------------------------------- Matching ------------------------------- */

/** Until when YouTube's search is left alone (this server instance). */
export interface SearchPause {
  until: number
}

const sharedPause: SearchPause = { until: 0 }

export interface MatchOptions {
  key: string
  cache?: MatchCache | null
  fetchFn?: FetchFn
  pause?: SearchPause
}

/** The video for each song, in the same order, under the song's own name. */
export async function matchTracks(
  tracks: SpotifyTrack[],
  { key, cache, fetchFn = fetch, pause = sharedPause }: MatchOptions,
): Promise<MusicMatch[]> {
  const chosen = new Map<number, MusicVideo>()

  /** Picks each song's first candidate that really plays in the embedded player. */
  const choose = async (candidates: Map<number, string[]>) => {
    const ids = [...new Set([...candidates.values()].flat())]
    if (!ids.length) return
    const { items } = await fetchVideos(key, ids, fetchFn)
    const playable = new Map(items.map((v) => [v.videoId, v]))
    for (const [i, options] of candidates) {
      const id = options.find((o) => playable.has(o))
      if (id) chosen.set(i, playable.get(id)!)
    }
  }

  const keys = tracks.map(songKey)
  if (cache) {
    const known = await cache.get([...new Set(keys)]).catch((error: unknown) => {
      console.warn('[music] match cache read failed', error)
      return new Map<string, string[]>()
    })
    await choose(
      new Map(
        keys.flatMap((k, i): [number, string[]][] => {
          const videos = known.get(k)
          return videos ? [[i, videos]] : []
        }),
      ),
    )
  }

  const search = async (query: string) => {
    if (Date.now() >= pause.until) {
      try {
        return await searchVideos(query, fetchFn)
      } catch (error) {
        if (error instanceof SearchBlockedError) pause.until = Date.now() + BLOCKED_PAUSE_MS
        console.warn('[music] search failed, using the official one', error)
      }
    }
    return searchOfficial(key, query, fetchFn)
  }
  const found = new Map<number, string[]>()
  const failed = new Set<number>()
  await Promise.all(
    tracks.map(async (track, i) => {
      if (chosen.has(i)) return
      try {
        const results = await search(`${track.artists} ${track.title}`)
        const ranked = rankCandidates(track, results).slice(0, KEEP)
        if (!ranked.length) return
        found.set(
          i,
          ranked.map((v) => v.videoId),
        )
      } catch (error) {
        console.warn('[music] could not search', error)
        failed.add(i)
      }
    }),
  )
  await choose(found)

  if (cache && found.size) {
    await cache
      .set(new Map([...found].map(([i, videos]) => [keys[i]!, videos])))
      .catch((error: unknown) => console.warn('[music] match cache write failed', error))
  }

  return tracks.map((track, i): MusicMatch => {
    const video = chosen.get(i)
    if (!video) return { status: failed.has(i) ? 'retry' : 'missing' }
    return {
      status: 'found',
      video: {
        videoId: video.videoId,
        title: track.title.slice(0, MUSIC_TITLE_MAX) || video.title,
        channel: track.artists.slice(0, MUSIC_CHANNEL_MAX),
        durationS: video.durationS,
        ...(track.id ? { spotifyId: track.id } : {}),
      },
    }
  })
}
