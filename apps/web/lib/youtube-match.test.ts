import type { MusicMatch } from '@share/shared/music'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpotifyTrack } from './spotify'
import { matchTracks, rankCandidates, type Candidate, type MatchCache } from './youtube-match'

const track = (title: string, artists: string, durationS: number): SpotifyTrack => ({
  id: null,
  title,
  artists,
  durationS,
})
const video = (videoId: string, channel: string, title: string, durationS: number): Candidate => ({
  videoId,
  channel,
  title,
  durationS,
})
const best = (t: SpotifyTrack, c: Candidate[]) => rankCandidates(t, c)[0]?.videoId

describe('rankCandidates', () => {
  it('prefers the version as long as the song over a longer music video', () => {
    expect(
      best(track("Choosin' Texas", 'Ella Langley', 232), [
        video('clip', 'Ella Langley', "Ella Langley - Choosin' Texas (Official Video)", 422),
        video('lyric', 'Ella Langley', "Ella Langley - Choosin' Texas (Official Lyric Video)", 232),
        video('live', 'CMA', 'Ella Langley – “Choosin’ Texas” | Live at CMA Fest 2026', 235),
      ]),
    ).toBe('lyric')
  })

  it('tells songs with the same name apart', () => {
    expect(
      best(track('Babydoll', 'Dominic Fike', 98), [
        video('other', 'Jamie Miller', 'Jamie Miller - Babydoll', 98),
        video('longer', 'Dominic Fike', 'Babydoll', 154),
        video('right', 'Dominic Fike', 'Dominic Fike "Babydoll" (Official Audio)', 100),
      ]),
    ).toBe('right')
  })

  it('avoids live and altered versions, unless the song is one', () => {
    const options = [
      video('live', 'Artist', 'Artist - Song (Live)', 200),
      video('slow', 'Fan', 'Artist - Song (slowed + reverb)', 201),
      video('plain', 'Fan', 'Artist - Song', 206),
    ]
    expect(best(track('Song', 'Artist', 200), options)).toBe('plain')
    expect(best(track('Song - Live', 'Artist', 200), options)).toBe('live')
  })

  it('prefers the artist over tribute bands, rehearsals and dated shows', () => {
    expect(
      best(track('Everywhere - 2017 Remaster', 'Fleetwood Mac', 226), [
        video('tribute', 'Rumours Of Fleetwood Mac', 'Fleetwood Mac "Everywhere"', 227),
        video('right', 'Fleetwood Mac', 'Fleetwood Mac - Everywhere (Official Audio)', 227),
      ]),
    ).toBe('right')
    expect(
      best(track('Losing My Religion', 'R.E.M.', 268), [
        video('show', 'remhq', 'R.E.M. - Losing My Religion (Trafalgar Square 2001)', 265),
        video('right', 'remhq', 'R.E.M. - Losing My Religion (Official Video)', 276),
      ]),
    ).toBe('right')
  })

  it('ignores the extras in the title', () => {
    expect(
      best(track('Go Easy (from GTAVI: The Album)', 'Dua Lipa', 192), [
        video('a', 'Dua Lipa', 'Go Easy', 192),
      ]),
    ).toBe('a')
    expect(
      best(track('Hey - Remastered 2011', 'Artist', 192), [video('a', 'ArtistVEVO', 'Hey', 192)]),
    ).toBe('a')
  })

  it('takes nothing over the wrong song', () => {
    expect(
      rankCandidates(track('Song', 'Artist', 200), [
        video('a', 'Artist', 'Something Else', 200),
        video('b', 'Artist', 'Song (1 hour)', 3600),
        video('c', 'Artist', 'Song', 0),
        video('d', 'Nobody', 'Song', 240),
      ]),
    ).toEqual([])
  })
})

const vid = (n: number, k: number) => `v${String(n).padStart(5, '0')}xxxx${k}`
const sid = (n: number) => String(n).padStart(22, '0')
const tracks = (n: number): SpotifyTrack[] =>
  Array.from({ length: n }, (_, i) => ({
    id: sid(i),
    title: `Song${i}`,
    artists: 'Artist',
    durationS: 200,
  }))

/** Fake YouTube: every song has two videos; `blocked` can't be embedded. */
function fakeYoutube({
  blocked = [] as string[],
  empty = false,
  refuses = false,
  officialDown = false,
} = {}) {
  const calls = { search: 0, official: 0 }
  const fetchFn = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/youtubei/v1/search')) {
      calls.search++
      if (refuses) return new Response('', { status: 403 })
      const { query } = JSON.parse(String(init?.body)) as { query: string }
      const n = Number(/Song(\d+)/.exec(query)![1])
      // The first songs answer last: order must not depend on it.
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, 10 - n)))
      const renderer = (k: number) => ({
        videoRenderer: {
          videoId: vid(n, k),
          title: { runs: [{ text: `Song${n}` }] },
          ownerText: { runs: [{ text: 'Artist' }] },
          lengthText: { simpleText: '3:20' },
        },
      })
      return Response.json({
        contents: { list: empty ? [] : [renderer(0), { ad: {} }, renderer(1)] },
      })
    }
    if (url.pathname.endsWith('/search')) {
      calls.official++
      if (officialDown) return new Response('', { status: 403 })
      const n = Number(/Song(\d+)/.exec(url.searchParams.get('q')!)![1])
      return Response.json({ items: [{ id: { videoId: vid(n, 0) } }] })
    }
    return Response.json({
      items: url.searchParams
        .get('id')!
        .split(',')
        .map((id) => ({
          id,
          snippet: { title: `Song${Number(id.slice(1, 6))}`, channelTitle: 'Artist' },
          contentDetails: { duration: 'PT3M20S' },
          status: { embeddable: !blocked.includes(id) },
        })),
    })
  }) as typeof fetch
  return { fetchFn, calls }
}

const videoIds = (matches: MusicMatch[]) =>
  matches.map((m) => (m.status === 'found' ? m.video.videoId : m.status))

describe('matchTracks', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the order and the Spotify names', async () => {
    const { fetchFn } = fakeYoutube()
    const res = await matchTracks(tracks(3), { key: 'k', pause: { until: 0 }, fetchFn })
    expect(videoIds(res)).toEqual([vid(0, 0), vid(1, 0), vid(2, 0)])
    expect(res[2]).toEqual({
      status: 'found',
      video: {
        videoId: vid(2, 0),
        title: 'Song2',
        channel: 'Artist',
        durationS: 200,
        spotifyId: sid(2),
      },
    })
  })

  it('falls to the next video when one cannot be embedded', async () => {
    const { fetchFn } = fakeYoutube({ blocked: [vid(0, 0), vid(1, 0), vid(1, 1)] })
    const res = await matchTracks(tracks(3), { key: 'k', pause: { until: 0 }, fetchFn })
    expect(videoIds(res)).toEqual([vid(0, 1), 'missing', vid(2, 0)])
  })

  it('says when YouTube does not have it', async () => {
    const { fetchFn } = fakeYoutube({ empty: true })
    const res = await matchTracks(tracks(1), { key: 'k', pause: { until: 0 }, fetchFn })
    expect(videoIds(res)).toEqual(['missing'])
  })

  it('searches only once for songs it knows, by their names', async () => {
    const stored = new Map<string, string[]>()
    const cache: MatchCache = {
      get: async (keys) =>
        new Map(keys.flatMap((k) => (stored.has(k) ? [[k, stored.get(k)!] as const] : []))),
      set: async (found) => found.forEach((v, k) => stored.set(k, v)),
    }
    const { fetchFn, calls } = fakeYoutube()
    const options = { key: 'k', pause: { until: 0 }, fetchFn, cache }
    const first = await matchTracks(tracks(3), options)
    expect(calls.search).toBe(3)
    expect(await matchTracks(tracks(3), options)).toEqual(first)
    expect(calls.search).toBe(3)
    // The same Spotify id under another name can't take the stored video, nor replace it.
    const fake = { ...tracks(1)[0]!, title: 'Song7' }
    expect(videoIds(await matchTracks([fake], options))).toEqual([vid(7, 0)])
    expect(await matchTracks(tracks(3), options)).toEqual(first)
  })

  it('works when the cache is down', async () => {
    const down = () => Promise.reject(new Error('down'))
    const { fetchFn } = fakeYoutube()
    const cache = { get: down, set: down }
    const res = await matchTracks(tracks(2), { key: 'k', pause: { until: 0 }, fetchFn, cache })
    expect(videoIds(res)).toEqual([vid(0, 0), vid(1, 0)])
  })

  it('uses the official search when refused, and leaves the other one alone', async () => {
    const { fetchFn, calls } = fakeYoutube({ refuses: true })
    const options = { key: 'k', pause: { until: 0 }, fetchFn }
    expect(videoIds(await matchTracks(tracks(2), options))).toEqual([vid(0, 0), vid(1, 0)])
    expect(calls).toEqual({ search: 2, official: 2 })
    await matchTracks(tracks(2), options)
    expect(calls).toEqual({ search: 2, official: 4 })
  })

  it('asks to try later when nothing answers', async () => {
    const { fetchFn } = fakeYoutube({ refuses: true, officialDown: true })
    const res = await matchTracks(tracks(2), { key: 'k', pause: { until: 0 }, fetchFn })
    expect(videoIds(res)).toEqual(['retry', 'retry'])
  })
})
