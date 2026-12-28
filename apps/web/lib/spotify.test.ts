import { describe, expect, it, vi } from 'vitest'
import { SpotifyFormatError, fetchSpotify, parseEmbedPage } from './spotify'

const ID = '4uLU6hMCjMI75M1A2tKUQC'
const page = (pageProps: object) =>
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script></html>`
const entity = (e: object) => page({ state: { data: { entity: e } } })
const row = (extra: object = {}) => ({
  uri: `spotify:track:${ID}`,
  title: 'Song',
  subtitle: 'One,\u00a0Two',
  duration: 200400,
  entityType: 'track',
  ...extra,
})

describe('parseEmbedPage', () => {
  it('reads a song', () => {
    const html = entity({
      uri: `spotify:track:${ID}`,
      name: 'Song',
      duration: 213560,
      artists: [{ name: 'One' }, { name: 'Two' }],
    })
    expect(parseEmbedPage(html)).toEqual({
      tracks: [{ id: ID, title: 'Song', artists: 'One, Two', durationS: 214 }],
      truncated: false,
    })
  })

  it('reads a list, without podcasts, and keeps local files without an id', () => {
    const html = entity({
      uri: `spotify:playlist:${ID}`,
      name: 'List',
      duration: 0,
      trackList: [row(), row({ entityType: 'episode' }), row({ uri: 'spotify:local:a:b:c:1' })],
    })
    const res = parseEmbedPage(html)!
    expect(res.title).toBe('List')
    expect(res.tracks.map((t) => t.id)).toEqual([ID, null])
    expect(res.tracks[0]!.artists).toBe('One, Two')
    expect(res.truncated).toBe(false)
  })

  it('says when the list may go on', () => {
    const list = (length: number) =>
      parseEmbedPage(
        entity({ uri: 'x', name: 'L', trackList: Array.from({ length }, () => row()) }),
      )!
    expect(list(100).truncated).toBe(true)
    // The page leaves out local files from its 100.
    expect(list(97).truncated).toBe(true)
    expect(list(60).truncated).toBe(false)
  })

  it('tells missing from unreadable', () => {
    expect(parseEmbedPage(page({ status: 404, title: 'Page not found' }))).toBeNull()
    expect(() => parseEmbedPage('<html></html>')).toThrow(SpotifyFormatError)
    expect(() => parseEmbedPage(page({ state: { data: {} } }))).toThrow(SpotifyFormatError)
    expect(() => parseEmbedPage(page({}))).toThrow(SpotifyFormatError)
  })
})

const app = { id: 'client', secret: 'secret' }

/** Spotify with a playlist of these rows; `fail` answers the API with that status. */
function fakeSpotify(rows: unknown[], fail?: number) {
  const calls: string[] = []
  const fetchFn = (async (input: string) => {
    const url = new URL(input)
    calls.push(url.pathname)
    if (url.pathname === '/api/token') return Response.json({ access_token: 't', expires_in: 3600 })
    if (url.pathname.startsWith('/embed/')) {
      return new Response(entity({ uri: 'x', name: 'Page', trackList: [row()] }))
    }
    if (fail) return new Response('no', { status: fail })
    if (!url.pathname.endsWith('/items')) return Response.json({ name: 'My  list' })
    const at = Number(url.searchParams.get('offset'))
    return Response.json({ total: rows.length, items: rows.slice(at, at + 100) })
  }) as typeof fetch
  return { fetchFn, calls }
}
const song = (n: number, extra: object = {}) => ({
  item: {
    type: 'track',
    uri: `spotify:track:${String(n).padStart(22, '0')}`,
    name: `Song ${n}`,
    duration_ms: 200400,
    artists: [{ name: 'One' }, { name: 'Two' }],
    ...extra,
  },
})
const songs = (length: number) => Array.from({ length }, (_, n) => song(n))
const list = { type: 'playlist', id: ID } as const

describe('fetchSpotify, playlists', () => {
  it('reads the whole playlist, in order', async () => {
    const { fetchFn, calls } = fakeSpotify(songs(322))
    const res = (await fetchSpotify(list, 500, fetchFn, app))!
    expect(res).toMatchObject({ title: 'My list', truncated: false })
    expect(res.tracks.map((t) => t.title)).toEqual(songs(322).map((s) => s.item.name))
    expect(res.tracks[321]).toEqual({
      id: '321'.padStart(22, '0'),
      title: 'Song 321',
      artists: 'One, Two',
      durationS: 200,
    })
    expect(calls.filter((c) => c.endsWith('/items'))).toHaveLength(4)
    expect(calls.some((c) => c.startsWith('/embed/'))).toBe(false)
  })

  it('stops at what the app takes', async () => {
    const { fetchFn, calls } = fakeSpotify(songs(900))
    const res = (await fetchSpotify(list, 200, fetchFn, app))!
    expect(res.tracks).toHaveLength(200)
    expect(res.truncated).toBe(true)
    expect(calls.filter((c) => c.endsWith('/items'))).toHaveLength(2)
  })

  it('leaves out podcasts and removed songs, and keeps local files without an id', async () => {
    const rows = [
      song(1),
      song(2, { type: 'episode' }),
      { item: null },
      song(3, { uri: 'spotify:local:a:b:c:1' }),
    ]
    const res = (await fetchSpotify(list, 500, fakeSpotify(rows).fetchFn, app))!
    expect(res.tracks.map((t) => [t.title, !!t.id])).toEqual([
      ['Song 1', true],
      ['Song 3', false],
    ])
  })

  it('falls back to the embed page when the API refuses or there is no key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const status of [401, 403, 404, 429, 500]) {
      const res = await fetchSpotify(list, 500, fakeSpotify(songs(5), status).fetchFn, app)
      expect(res).toMatchObject({ title: 'Page', tracks: [{ id: ID }] })
    }
    expect(warn).toHaveBeenCalledTimes(5)
    const { fetchFn, calls } = fakeSpotify(songs(5))
    expect((await fetchSpotify(list, 500, fetchFn, null))!.title).toBe('Page')
    expect(calls).toEqual([`/embed/playlist/${ID}`])
    warn.mockRestore()
  })
})

describe('fetchSpotify', () => {
  it('asks for the embed page', async () => {
    const urls: string[] = []
    const fetchFn = (async (url: string) => {
      urls.push(url)
      return new Response(page({ status: 404 }))
    }) as typeof fetch
    expect(await fetchSpotify({ type: 'album', id: ID }, 500, fetchFn, app)).toBeNull()
    expect(urls).toEqual([`https://open.spotify.com/embed/album/${ID}`])
  })
})
