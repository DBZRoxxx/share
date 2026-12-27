import type { SpotifyLink } from '@share/shared/music'
import { z } from 'zod'

/**
 * Reads what a public Spotify link holds (names, artists, durations) from
 * Spotify's own embed page: no account, no key. It isn't an official API, so
 * a change on their side shows up here as SpotifyFormatError.
 */

/** The embed page lists at most this many songs. */
export const SPOTIFY_LIST_MAX = 100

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
      truncated: entity.trackList.length >= SPOTIFY_LIST_MAX,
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

export async function fetchSpotify(
  link: SpotifyLink,
  fetchFn: typeof fetch = fetch,
): Promise<SpotifyContent | null> {
  const res = await fetchFn(`https://open.spotify.com/embed/${link.type}/${link.id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(8000),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Spotify embed ${res.status}`)
  return parseEmbedPage(await res.text())
}
