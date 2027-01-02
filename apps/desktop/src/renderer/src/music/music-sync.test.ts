import {
  parseMusicMessage,
  type MusicCommand,
  type MusicMatch,
  type QueueItem,
} from '@share/shared/music'
import type { Room } from 'livekit-client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { takeMusicSnapshot, useMusic } from './music-store'
import type { Controllers } from './music-control'
import { ALONE_MS, MusicSync, type MatchSongs } from './music-sync'

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

const song = (n: number): QueueItem => ({
  id: `q${n}`,
  title: `Song ${n}`,
  channel: 'Artist',
  durationS: 200,
  mode: 'audio',
  addedBy: 'me',
  addedByName: 'Me',
})
const videoId = (n: number) => `video${String(n).padStart(6, '0')}`
const find: MatchSongs = async (songs) =>
  songs.map((s): MusicMatch => ({
    status: 'found',
    video: { ...s, videoId: videoId(Number(s.title.slice(5))) },
  }))

/** Alone in the room, so always the host. */
function fakeRoom() {
  return {
    localParticipant: { identity: 'me', sendText: vi.fn(async () => {}) },
    remoteParticipants: new Map(),
    registerTextStreamHandler: vi.fn(),
    unregisterTextStreamHandler: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  } as unknown as Room
}

const room = () => useMusic.getState().room!
const flush = () => vi.advanceTimersByTimeAsync(0)

describe('shuffle', () => {
  it('tells the room whether it is on', () => {
    useMusic.getState().reset()
    const room = fakeRoom()
    room.remoteParticipants.set('other', {} as never)
    const sync = new MusicSync(room, find)
    const sent = () => {
      const calls = vi.mocked(room.localParticipant.sendText).mock.calls
      return parseMusicMessage(calls.at(-1)![0])
    }
    const songs = [1, 2, 3].map((n) => ({ ...song(n), videoId: videoId(n) }))
    sync.command({ op: 'add', items: songs })
    sync.command({ op: 'shuffle', on: true })
    expect(sent()).toMatchObject({ t: 'state', shuffle: true })
    expect(takeMusicSnapshot()?.playback.shuffle).toBe(true)
    sync.command({ op: 'shuffle', on: false })
    expect(sent()).toMatchObject({ t: 'state', shuffle: false, queue: songs })
    sync.dispose()
  })
})

describe('repeat', () => {
  it('takes out videos that cannot play instead of trying them forever', () => {
    useMusic.getState().reset()
    const sync = new MusicSync(fakeRoom(), find)
    sync.command({ op: 'add', items: [1, 2].map((n) => ({ ...song(n), videoId: videoId(n) })) })
    sync.command({ op: 'repeat', on: true })
    expect(takeMusicSnapshot()?.playback.repeat).toBe(true)
    sync.failed(videoId(1), 'x')
    expect(room().queue.map((i) => i.id)).toEqual(['q2'])
    sync.failed(videoId(2), 'x')
    expect(room()).toMatchObject({ queue: [], playing: false })
    sync.dispose()
  })
})

describe('looking up Spotify songs', () => {
  let sync: MusicSync
  const start = (match: MatchSongs) => {
    sync = new MusicSync(fakeRoom(), match)
    sync.start()
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    useMusic.getState().reset()
  })
  afterEach(() => {
    sync.dispose()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('finds three at a time and one more per song that goes by', async () => {
    const match = vi.fn(find)
    start(match)
    sync.command({ op: 'add', items: [1, 2, 3, 4, 5, 6].map(song) })
    await flush()
    expect(room().queue.filter((i) => i.videoId)).toHaveLength(3)
    expect(match).toHaveBeenCalledTimes(1)
    sync.ended(videoId(1))
    await flush()
    expect(room()).toMatchObject({ index: 1, playing: true })
    expect(room().queue.filter((i) => i.videoId)).toHaveLength(4)
    expect(match).toHaveBeenCalledTimes(2)
    expect(match.mock.calls[1]![0].map((s) => s.title)).toEqual(['Song 4'])
  })

  it('keeps the position still until the video is found', async () => {
    let answer = () => {}
    start((songs) => new Promise((resolve) => (answer = () => resolve(find(songs)))))
    sync.command({ op: 'add', items: [song(1)] })
    await vi.advanceTimersByTimeAsync(12_000)
    expect(room().positionS).toBe(0)
    answer()
    await flush()
    expect(room().queue[0]!.videoId).toBe(videoId(1))
    expect(room()).toMatchObject({ playing: true, positionS: 0 })
  })

  it('pauses after a few failures, keeps the queue and tries again on play', async () => {
    let up = false
    const match = vi.fn<MatchSongs>((songs) =>
      up ? find(songs) : Promise.reject(new Error('down')),
    )
    start(match)
    sync.command({ op: 'add', items: [song(1), song(2)] })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(match).toHaveBeenCalledTimes(3)
    expect(room()).toMatchObject({ index: 0, playing: false })
    expect(room().queue).toHaveLength(2)
    up = true
    sync.command({ op: 'play' })
    await flush()
    expect(room().playing).toBe(true)
    expect(room().queue.every((i) => i.videoId)).toBe(true)
  })

  it('skips songs YouTube does not have', async () => {
    start(async (songs) =>
      songs.map((s, i): MusicMatch =>
        s.title === 'Song 1'
          ? { status: 'missing' }
          : { status: 'found', video: { ...s, videoId: videoId(i) } },
      ),
    )
    sync.command({ op: 'add', items: [song(1), song(2)] })
    await flush()
    expect(room().queue.map((i) => i.title)).toEqual(['Song 2'])
    expect(room()).toMatchObject({ index: 0, playing: true })
  })
})

describe('at a mesa', () => {
  let sync: MusicSync
  let lk: Room
  let who: Controllers
  const ready = (n: number) => ({ ...song(n), addedBy: 'mestre', videoId: videoId(n) })
  const start = (controllers: Controllers, others: string[] = ['mestre', 'ana']) => {
    who = controllers
    lk = fakeRoom()
    for (const id of others) lk.remoteParticipants.set(id, {} as never)
    sync = new MusicSync(lk, find, () => who)
    sync.start()
  }
  /** Someone else's command arrives. */
  const from = async (identity: string, cmd: MusicCommand) => {
    const handler = vi.mocked(lk.registerTextStreamHandler).mock.calls[0]![1]
    const raw = JSON.stringify({ v: 1, t: 'cmd', cmd })
    handler({ readAll: async () => raw } as never, { identity })
    await flush()
  }
  /** This app hosts music the Mestre started. */
  const playing = async () => {
    await from('mestre', { op: 'add', items: [ready(1), ready(2)] })
    expect(room()).toMatchObject({ host: 'me', playing: true })
  }
  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(toast).mockClear()
    vi.mocked(toast.error).mockClear()
    useMusic.getState().reset()
  })
  afterEach(() => {
    sync.dispose()
    vi.useRealTimers()
  })

  it('takes commands only from the Mestre', async () => {
    start(['mestre'])
    await from('ana', { op: 'add', items: [ready(1)] })
    sync.command({ op: 'add', items: [ready(1)] })
    expect(useMusic.getState().room).toBeNull()
    await playing()
    await from('ana', { op: 'clear' })
    sync.command({ op: 'clear' })
    expect(room().queue).toHaveLength(2)
    await from('mestre', { op: 'pause', positionS: 3 })
    expect(room().playing).toBe(false)
    // Nobody is trusted until the mesa loads.
    who = 'unknown'
    await from('mestre', { op: 'clear' })
    expect(room().queue).toHaveLength(2)
  })

  it('does not tell the others what plays', async () => {
    start(['mestre'])
    await playing()
    sync.failed(videoId(1), 'x')
    expect(toast).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
    expect(room().index).toBe(1)
  })

  it('does as the Mestre says even when someone else hosts', async () => {
    start(['mestre'])
    await playing()
    useMusic.setState({ room: { ...room(), host: 'ana' } })
    await from('mestre', { op: 'pause', positionS: 3 })
    expect(room()).toMatchObject({ host: 'me', playing: false })
  })

  it('pauses after two minutes without a Mestre, not before', async () => {
    start(['mestre'])
    await playing()
    lk.remoteParticipants.delete('mestre')
    await vi.advanceTimersByTimeAsync(ALONE_MS - 10_000)
    expect(room().playing).toBe(true)
    // A short drop does not count.
    lk.remoteParticipants.set('mestre', {} as never)
    await vi.advanceTimersByTimeAsync(6_000)
    lk.remoteParticipants.delete('mestre')
    await vi.advanceTimersByTimeAsync(ALONE_MS - 10_000)
    expect(room().playing).toBe(true)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(room()).toMatchObject({ playing: false })
    expect(room().queue).toHaveLength(2)
  })

  it('changes nothing in voice channels', async () => {
    start('everyone', ['ana'])
    await from('ana', { op: 'add', items: [{ ...ready(1), addedBy: 'ana', durationS: 0 }] })
    expect(toast).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(ALONE_MS * 2)
    expect(room().playing).toBe(true)
    sync.command({ op: 'clear' })
    expect(room().queue).toEqual([])
  })
})
