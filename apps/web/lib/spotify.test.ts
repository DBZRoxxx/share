import { describe, expect, it } from 'vitest'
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
    const trackList = Array.from({ length: 100 }, () => row())
    expect(parseEmbedPage(entity({ uri: 'x', name: 'L', trackList }))!.truncated).toBe(true)
  })

  it('tells missing from unreadable', () => {
    expect(parseEmbedPage(page({ status: 404, title: 'Page not found' }))).toBeNull()
    expect(() => parseEmbedPage('<html></html>')).toThrow(SpotifyFormatError)
    expect(() => parseEmbedPage(page({ state: { data: {} } }))).toThrow(SpotifyFormatError)
    expect(() => parseEmbedPage(page({}))).toThrow(SpotifyFormatError)
  })
})

describe('fetchSpotify', () => {
  it('asks for the embed page', async () => {
    const urls: string[] = []
    const fetchFn = (async (url: string) => {
      urls.push(url)
      return new Response(page({ status: 404 }))
    }) as typeof fetch
    expect(await fetchSpotify({ type: 'album', id: ID }, fetchFn)).toBeNull()
    expect(urls).toEqual([`https://open.spotify.com/embed/album/${ID}`])
  })
})
