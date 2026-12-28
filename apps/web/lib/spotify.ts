import type { SpotifyLink } from '@share/shared/music'
import { z } from 'zod'

/**
 * Reads what a public Spotify link holds (names, artists, durations).
 *
 * Playlists come whole from the Web API, with this server's own app
 * (SPOTIFY_CLIENT_ID / _SECRET; its owner needs Premium). Everything else, and
 * playlists the API refuses (Spotify's own) or can't answer for, comes from
 * Spotify's embed page: no key, but only the first songs. That page isn't an
 * official API, so a change on their side shows up here as SpotifyFormatError.
 */

/** The embed page lists at most this many songs. */
export const SPOTIFY_LIST_MAX = 100
/**
 * It drops some of those without a word (files from the owner's computer), so
 * a playlist with nearly as many may go on.
 */
const LIST_MAY_GO_ON = 90

export interface SpotifyTrack {
  /** Null for files the playlist's owner added from their computer. */
  id: string | null
  title: string
  /** Comma-separated, the main one first. */
  artists: string
  durationS: number
}

export interface SpotifyContent {
  /** Name of the album or playlist. */
  title?: string
  tracks: SpotifyTrack[]
  truncated: boolean
}

export class SpotifyFormatError extends Error {}

const entitySchema = z.object({
  uri: z.string(),
  name: z.string(),
  duration: z.number().optional(),
  artists: z.array(z.object({ name: z.string() })).optional(),
  trackList: z
    .array(
      z.object({
        uri: z.string(),
        title: z.string(),
        subtitle: z.string(),
        duration: z.number(),
        entityType: z.string().optional(),
      }),
    )
    .optional(),
})

const pageSchema = z.object({
  props: z.object({
    pageProps: z.object({
      status: z.number().optional(),
      state: z.object({ data: z.object({ entity: entitySchema }) }).optional(),
    }),
  }),
})

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const trackId = (uri: string) => /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri)?.[1] ?? null

/** Null when the page says there is nothing public there. */
export function parseEmbedPage(html: string): SpotifyContent | null {
  const raw = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html)?.[1]
  if (!raw) throw new SpotifyFormatError('no data in the embed page')
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    throw new SpotifyFormatError('unreadable data in the embed page')
  }
  const page = pageSchema.safeParse(data)
  if (!page.success) throw new SpotifyFormatError(page.error.message.slice(0, 500))
  const { status, state } = page.data.props.pageProps
  if (!state) {
    if (status && status >= 400 && status < 500) return null
    throw new SpotifyFormatError(`embed page without content (status ${status})`)
  }

  const { entity } = state.data
  if (entity.trackList) {
    return {
      title: clean(entity.name),
      tracks: entity.trackList
        .filter((t) => (t.entityType ?? 'track') === 'track')
        .map((t) => ({
          id: trackId(t.uri),
          title: clean(t.title),
          artists: clean(t.subtitle),
          durationS: Math.round(t.duration / 1000),
        })),
      truncated: entity.trackList.length >= LIST_MAY_GO_ON,
    }
  }
  if (!entity.artists || !entity.duration) throw new SpotifyFormatError('song without details')
  return {
    tracks: [
      {
        id: trackId(entity.uri),
        title: clean(entity.name),
        artists: clean(entity.artists.map((a) => a.name).join(', ')),
        durationS: Math.round(entity.duration / 1000),
      },
    ],
    truncated: false,
  }
}

const API = 'https://api.spotify.com/v1'
const PAGE = 100

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number() })
const playlistSchema = z.object({ name: z.string() })
const playlistPageSchema = z.object({
  total: z.number(),
  items: z.array(
    z.object({
      // Null for songs no longer on Spotify.
      item: z
        .object({
          type: z.string(),
          uri: z.string(),
          name: z.string(),
          duration_ms: z.number(),
          artists: z.array(z.object({ name: z.string() })).optional(),
        })
        .nullish(),
    }),
  ),
})

export interface SpotifyApp {
  id: string
  secret: string
}

function appFromEnv(): SpotifyApp | null {
  const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = process.env
  return id && secret ? { id, secret } : null
}

/** The app's token, kept until shortly before it expires. */
let token: { value: string; clientId: string; until: number } | null = null

async function appToken(app: SpotifyApp, fetchFn: typeof fetch): Promise<string> {
  if (token && token.clientId === app.id && Date.now() < token.until) return token.value
  const res = await fetchFn('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${app.id}:${app.secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`Spotify token ${res.status}`)
  const { access_token: value, expires_in } = tokenSchema.parse(await res.json())
  token = { value, clientId: app.id, until: Date.now() + (expires_in - 60) * 1000 }
  return value
}

/** A public playlist's first `max` songs, from the Web API. */
export async function fetchApiPlaylist(
  app: SpotifyApp,
  id: string,
  max: number,
  fetchFn: typeof fetch = fetch,
): Promise<SpotifyContent> {
  const bearer = await appToken(app, fetchFn)
  const get = async (path: string, params: Record<string, string>) => {
    const res = await fetchFn(`${API}/playlists/${id}${path}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${bearer}` },
      signal: AbortSignal.timeout(6000),
    })
    if (res.status === 401) token = null
    if (!res.ok) throw new Error(`Spotify API ${res.status}`)
    return res.json() as Promise<unknown>
  }
  const page = async (offset: number) =>
    playlistPageSchema.parse(
      await get('/items', {
        limit: String(PAGE),
        offset: String(offset),
        fields: 'total,items(item(type,uri,name,duration_ms,artists(name)))',
      }),
    )

  const [info, first] = await Promise.all([get('', { fields: 'name' }), page(0)])
  const offsets: number[] = []
  for (let at = PAGE; at < Math.min(first.total, max); at += PAGE) offsets.push(at)
  const pages = [first, ...(await Promise.all(offsets.map(page)))]
  const tracks = pages
    .flatMap((p) => p.items)
    .flatMap(({ item }): SpotifyTrack[] => {
      if (item?.type !== 'track' || !clean(item.name)) return []
      return [
        {
          id: trackId(item.uri),
          title: clean(item.name),
          artists: clean((item.artists ?? []).map((a) => a.name).join(', ')),
          durationS: Math.round(item.duration_ms / 1000),
        },
      ]
    })
  return {
    title: clean(playlistSchema.parse(info).name),
    tracks: tracks.slice(0, max),
    truncated: first.total > pages.length * PAGE || tracks.length > max,
  }
}

/** Null when the link leads to nothing public. */
export async function fetchSpotify(
  link: SpotifyLink,
  max = SPOTIFY_LIST_MAX,
  fetchFn: typeof fetch = fetch,
  app: SpotifyApp | null = appFromEnv(),
): Promise<SpotifyContent | null> {
  if (link.type === 'playlist' && app) {
    try {
      return await fetchApiPlaylist(app, link.id, max, fetchFn)
    } catch (error) {
      // 404 is normal for Spotify's own playlists; the page has their first songs.
      console.warn('[music] spotify api failed, using the embed page', error)
    }
  }
  const res = await fetchFn(`https://open.spotify.com/embed/${link.type}/${link.id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Spotify embed ${res.status}`)
  return parseEmbedPage(await res.text())
}
