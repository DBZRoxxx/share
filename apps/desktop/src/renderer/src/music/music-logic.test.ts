import {
  MUSIC_QUEUE_MAX,
  currentItem,
  type MusicMatch,
  type MusicPlayback,
  type QueueItem,
} from '@share/shared/music'
import { describe, expect, it } from 'vitest'
import {
  EMPTY_PLAYBACK,
  acceptsState,
  acceptsTick,
  advance,
  applyCommand,
  applyMatches,
  electHost,
  expectedPosition,
  formatTime,
  listedQueue,
  lostItems,
  needsSeek,
  songsToMatch,
} from './music-logic'

const item = (id: string, extra: Partial<QueueItem> = {}): QueueItem => ({
  id,
  videoId: `video${id.padStart(6, '0')}`.slice(0, 11),
  title: `Song ${id}`,
  channel: 'Artist',
  durationS: 200,
  mode: 'audio',
  addedBy: 'a',
  addedByName: 'A',
  ...extra,
})

const playing = (ids: string[], index = 0, positionS = 10): MusicPlayback => ({
  queue: ids.map((id) => item(id)),
  index,
  playing: true,
  positionS,
})

describe('applyCommand', () => {
  it('starts playing what is added to an empty room', () => {
    const p = applyCommand(EMPTY_PLAYBACK, { op: 'add', items: [item('1'), item('2')] }, 0)!
    expect(currentItem(p)?.id).toBe('1')
    expect(p).toMatchObject({ index: 0, playing: true, positionS: 0 })
  })

  it('starts at the link time', () => {
    const p = applyCommand(EMPTY_PLAYBACK, { op: 'add', items: [item('1', { startS: 42 })] }, 0)!
    expect(p.positionS).toBe(42)
  })

  it('shuffles only what is still to come, without touching the song playing', () => {
    const p = playing(['1', '2', '3', '4', '5'], 1)
    const next = applyCommand(p, { op: 'shuffle' }, 57, () => 0)!
    const ids = next.queue.map((i) => i.id)
    expect(ids.slice(0, 2)).toEqual(['1', '2'])
    expect(ids.slice(2)).not.toEqual(['3', '4', '5'])
    expect([...ids].sort()).toEqual(['1', '2', '3', '4', '5'])
    expect(next).toMatchObject({ index: 1, positionS: 57, playing: true })
  })

  it('always changes the order when there are two songs to come', () => {
    // This draw leaves every song in its place.
    const same = applyCommand(playing(['1', '2', '3']), { op: 'shuffle' }, 0, () => 0.999)!
    expect(same.queue.map((i) => i.id)).toEqual(['1', '3', '2'])
  })

  it('turns shuffle on with few songs to come, but not without a queue', () => {
    const on = applyCommand(playing(['1', '2']), { op: 'shuffle', on: true }, 0)!
    expect(on.shuffle).toBe(true)
    expect(on.queue.map((i) => i.id)).toEqual(['1', '2'])
    expect(applyCommand(playing(['1']), { op: 'shuffle', on: true }, 0)!.queue).toHaveLength(1)
    expect(applyCommand(EMPTY_PLAYBACK, { op: 'shuffle', on: true }, 0)).toBeNull()
    // Two people pressing at once ask for the same thing.
    expect(applyCommand(on, { op: 'shuffle', on: true }, 0)).toBeNull()
  })

  const ids = (queue: QueueItem[]) => queue.map((i) => i.id)
  /** 1 is playing; then 3, 4 and 2 play, in that order. */
  const shuffling = () =>
    applyCommand(playing(['1', '2', '3', '4']), { op: 'shuffle', on: true }, 5, () => 0)!

  it('plays in a random order without changing the list people see', () => {
    let p = shuffling()
    const played = [currentItem(p)!.id]
    for (let n = 0; n < 3; n++) {
      p = applyCommand(p, { op: 'next', from: currentItem(p)!.id }, 0)!
      played.push(currentItem(p)!.id)
      expect(ids(listedQueue(p))).toEqual(['1', '2', '3', '4'])
    }
    expect(played).toEqual(['1', '3', '4', '2'])
    // "Previous" goes back to what really played before.
    p = applyCommand(p, { op: 'prev', from: '2', positionS: 0 }, 0)!
    expect(currentItem(p)?.id).toBe('4')
  })

  it('goes on from the current song in the list when shuffle is turned off', () => {
    let p = applyCommand(shuffling(), { op: 'next', from: '1' }, 5)!
    p = applyCommand(p, { op: 'shuffle', on: false }, 57)!
    expect(ids(p.queue)).toEqual(['1', '2', '3', '4'])
    expect(p).toMatchObject({ index: 2, positionS: 57, playing: true, shuffle: false })
    expect(p.queue.some((i) => 'order' in i)).toBe(false)
  })

  it('lists new songs last, and plays them at a random turn while shuffling', () => {
    const add = (random: () => number) =>
      applyCommand(shuffling(), { op: 'add', items: [item('5')] }, 0, random)!
    expect(ids(add(() => 0).queue)).toEqual(['1', '5', '3', '4', '2'])
    expect(ids(add(() => 0.999).queue)).toEqual(['1', '3', '4', '2', '5'])
    expect(ids(listedQueue(add(() => 0)))).toEqual(['1', '2', '3', '4', '5'])
  })

  it('picking a song while shuffling leaves the others to come', () => {
    let p = applyCommand(shuffling(), { op: 'jump', itemId: '2' }, 0)!
    expect(currentItem(p)?.id).toBe('2')
    expect(ids(p.queue.slice(p.index + 1))).toEqual(['3', '4'])
    // One that already played comes back without repeating what came after it.
    p = applyCommand(p, { op: 'jump', itemId: '1' }, 0)!
    expect(currentItem(p)?.id).toBe('1')
    expect(ids(p.queue.slice(p.index + 1))).toEqual(['3', '4'])
    expect(ids(listedQueue(p))).toEqual(['1', '2', '3', '4'])
  })

  it('picking a song after everything played plays it', () => {
    let p = shuffling()
    for (const from of ['1', '3', '4', '2']) p = applyCommand(p, { op: 'next', from }, 0)!
    expect(currentItem(p)).toBeUndefined()
    p = applyCommand(p, { op: 'jump', itemId: '3' }, 0)!
    expect(currentItem(p)?.id).toBe('3')
    expect(p).toMatchObject({ index: 3, playing: true })
  })

  it('stops shuffling when the queue is cleared', () => {
    const on = applyCommand(playing(['1', '2', '3']), { op: 'shuffle', on: true }, 0)!
    expect(applyCommand(on, { op: 'clear' }, 0)!.shuffle).toBeFalsy()
  })

  const repeating = (list: string[], index = 0) =>
    applyCommand(playing(list, index), { op: 'repeat', on: true }, 5)!

  it('starts over after the last song while repeating', () => {
    const p = repeating(['1', '2'], 1)
    expect(p).toMatchObject({ index: 1, positionS: 5, playing: true, repeat: true })
    const next = applyCommand(p, { op: 'next', from: '2' }, 200)!
    expect(next).toMatchObject({ index: 0, positionS: 0, playing: true })
    const off = applyCommand(p, { op: 'repeat', on: false }, 5)!
    expect(applyCommand(off, { op: 'next', from: '2' }, 200)!.playing).toBe(false)
    expect(applyCommand(p, { op: 'repeat', on: true }, 5)).toBeNull()
    expect(applyCommand(EMPTY_PLAYBACK, { op: 'repeat', on: true }, 0)).toBeNull()
    expect(applyCommand(p, { op: 'clear' }, 0)!.repeat).toBeFalsy()
  })

  it('repeats a queue of one song', () => {
    const next = applyCommand(repeating(['1']), { op: 'next', from: '1' }, 200)!
    expect(next).toMatchObject({ index: 0, positionS: 0, playing: true })
  })

  it('draws a new order each round while shuffling, without repeating a song in a row', () => {
    for (const random of [() => 0, () => 0.3, () => 0.6, () => 0.999]) {
      let p = applyCommand(shuffling(), { op: 'repeat', on: true }, 0)!
      for (const from of ['1', '3', '4', '2']) p = applyCommand(p, { op: 'next', from }, 0, random)!
      expect(p).toMatchObject({ index: 0, playing: true })
      expect(currentItem(p)?.id).not.toBe('2')
      expect(ids(p.queue).sort()).toEqual(['1', '2', '3', '4'])
      expect(ids(listedQueue(p))).toEqual(['1', '2', '3', '4'])
    }
  })

  it('turning repeat on after the end starts the queue again', () => {
    const over = applyCommand(playing(['1', '2'], 1), { op: 'next', from: '2' }, 0)!
    const p = applyCommand(over, { op: 'repeat', on: true }, 0)!
    expect(p).toMatchObject({ index: 0, playing: true })
  })

  it('goes back to the first song when the last one is removed while repeating', () => {
    const p = applyCommand(repeating(['1', '2'], 1), { op: 'remove', itemId: '2' }, 5)!
    expect(p).toMatchObject({ index: 0, playing: true, positionS: 0 })
    const none = applyCommand(repeating(['1']), { op: 'remove', itemId: '1' }, 5)!
    expect(none).toMatchObject({ queue: [], playing: false })
  })

  it('keeps played songs in a full queue while repeating', () => {
    const list = Array.from({ length: MUSIC_QUEUE_MAX - 1 }, (_, i) => `q${i}`)
    const p = repeating(list, 5)
    const next = applyCommand(p, { op: 'add', items: [item('x'), item('y')] }, 0)!
    expect(next.queue).toHaveLength(MUSIC_QUEUE_MAX)
    expect(next.queue[0]!.id).toBe('q0')
    expect(next.queue.at(-1)!.id).toBe('x')
    expect(applyCommand(next, { op: 'add', items: [item('z')] }, 0)).toBeNull()
  })

  it('queues behind what is playing, from where it really is', () => {
    const p = applyCommand(playing(['1']), { op: 'add', items: [item('2')] }, 57)!
    expect(p.queue.map((i) => i.id)).toEqual(['1', '2'])
    expect(p).toMatchObject({ index: 0, positionS: 57, playing: true })
  })

  it('keeps a paused song where it was when adding', () => {
    const paused = { ...playing(['1']), playing: false }
    const p = applyCommand(paused, { op: 'add', items: [item('2')] }, 57)!
    expect(p).toMatchObject({ positionS: 10, playing: false })
  })

  it('plays the new song when the queue had finished', () => {
    const ended: MusicPlayback = { ...playing(['1']), index: 1, playing: false, positionS: 0 }
    const p = applyCommand(ended, { op: 'add', items: [item('2')] }, 0)!
    expect(currentItem(p)?.id).toBe('2')
    expect(p.playing).toBe(true)
  })

  it('ignores items it already has', () => {
    expect(applyCommand(playing(['1']), { op: 'add', items: [item('1')] }, 0)).toBeNull()
  })

  it('drops played songs first when the queue is full', () => {
    const ids = Array.from({ length: MUSIC_QUEUE_MAX }, (_, i) => String(i))
    const p = applyCommand(playing(ids, 5), { op: 'add', items: [item('new')] }, 0)!
    expect(p.queue).toHaveLength(MUSIC_QUEUE_MAX)
    expect(currentItem(p)?.id).toBe('5')
    expect(p.queue.at(-1)?.id).toBe('new')
  })

  it('pauses and resumes at a position', () => {
    const paused = applyCommand(playing(['1']), { op: 'pause', positionS: 33 }, 0)!
    expect(paused).toMatchObject({ playing: false, positionS: 33 })
    expect(applyCommand(paused, { op: 'pause', positionS: 40 }, 0)).toBeNull()
    expect(applyCommand(paused, { op: 'play' }, 34)).toMatchObject({ playing: true, positionS: 34 })
  })

  it('keeps seeks inside the song', () => {
    expect(applyCommand(playing(['1']), { op: 'seek', positionS: 999 }, 0)?.positionS).toBe(200)
    const live = { ...playing(['1']), queue: [item('1', { durationS: 0 })] }
    expect(applyCommand(live, { op: 'seek', positionS: 999 }, 0)?.positionS).toBe(999)
  })

  it('skips once even when two people press next', () => {
    const p = playing(['1', '2', '3'])
    const once = applyCommand(p, { op: 'next', from: '1' }, 0)!
    expect(currentItem(once)?.id).toBe('2')
    expect(applyCommand(once, { op: 'next', from: '1' }, 0)).toBeNull()
  })

  it('stops after the last song', () => {
    const p = applyCommand(playing(['1']), { op: 'next', from: '1' }, 0)!
    expect(currentItem(p)).toBeUndefined()
    expect(p.playing).toBe(false)
  })

  it('goes back, or restarts a song already under way', () => {
    const p = playing(['1', '2'], 1, 1)
    expect(currentItem(applyCommand(p, { op: 'prev', from: '2', positionS: 1 }, 0)!)?.id).toBe('1')
    const restarted = applyCommand(p, { op: 'prev', from: '2', positionS: 50 }, 0)!
    expect(restarted).toMatchObject({ index: 1, positionS: 0, playing: true })
  })

  it('jumps to a song in the queue', () => {
    const p = applyCommand(playing(['1', '2', '3']), { op: 'jump', itemId: '3' }, 0)!
    expect(p).toMatchObject({ index: 2, positionS: 0, playing: true })
    expect(applyCommand(p, { op: 'jump', itemId: 'nope' }, 0)).toBeNull()
  })

  it('removes songs around the current one', () => {
    const p = playing(['1', '2', '3'], 1)
    const before = applyCommand(p, { op: 'remove', itemId: '1' }, 57)!
    expect(currentItem(before)?.id).toBe('2')
    expect(before.positionS).toBe(57)
    const after = applyCommand(p, { op: 'remove', itemId: '3' }, 57)!
    expect(currentItem(after)?.id).toBe('2')
    expect(after.positionS).toBe(57)
    const self = applyCommand(p, { op: 'remove', itemId: '2' }, 0)!
    expect(currentItem(self)?.id).toBe('3')
    expect(self).toMatchObject({ positionS: 0, playing: true })
    const last = applyCommand(playing(['1']), { op: 'remove', itemId: '1' }, 0)!
    expect(last).toMatchObject({ queue: [], playing: false })
  })

  it('clears everything', () => {
    expect(applyCommand(playing(['1', '2']), { op: 'clear' }, 0)).toEqual(EMPTY_PLAYBACK)
    expect(applyCommand(EMPTY_PLAYBACK, { op: 'clear' }, 0)).toBeNull()
  })
})

describe('songs without a video yet', () => {
  const pending = (id: string) => item(id, { videoId: undefined })
  const found = (id: string): MusicMatch => ({
    status: 'found',
    video: { videoId: `found${id.padStart(6, '0')}`, title: 'x', channel: 'x', durationS: 180 },
  })

  it('looks up only the current song and the next two', () => {
    const p = { ...playing([]), queue: ['1', '2', '3', '4', '5'].map(pending), index: 1 }
    expect(songsToMatch(p).map((i) => i.id)).toEqual(['2', '3', '4'])
    expect(songsToMatch(playing(['1', '2']))).toEqual([])
  })

  it('fills the videos in without moving the song that is playing', () => {
    const p = { ...playing(['1']), queue: [item('1'), pending('2'), pending('3')] }
    const next = applyMatches(p, new Map([['2', found('2')]]), 33)!
    expect(next.queue.map((i) => i.videoId)).toEqual(['video000001', 'found000002', undefined])
    expect(next.queue[1]).toMatchObject({ title: 'Song 2', durationS: 180 })
    expect(next).toMatchObject({ index: 0, playing: true, positionS: 33 })
  })

  it('takes out the songs YouTube does not have, even the current one', () => {
    const p = { ...playing([], 0, 0), queue: ['1', '2', '3'].map(pending) }
    const next = applyMatches(
      p,
      new Map<string, MusicMatch>([
        ['1', { status: 'missing' }],
        ['2', found('2')],
        ['3', { status: 'missing' }],
      ]),
      0,
    )!
    expect(next.queue.map((i) => i.id)).toEqual(['2'])
    expect(next).toMatchObject({ index: 0, playing: true, positionS: 0 })
  })

  it('changes nothing when the search has to be tried later', () => {
    const p = { ...playing([]), queue: [pending('1')] }
    expect(applyMatches(p, new Map([['1', { status: 'retry' }]]), 0)).toBeNull()
  })
})

describe('hosting', () => {
  it('elects the smallest identity', () => {
    expect(electHost(['c', 'a', 'b'])).toBe('a')
    expect(electHost([])).toBeNull()
  })

  it('accepts newer states from their own host only', () => {
    expect(acceptsState(null, { rev: 1, host: 'b' }, 'b')).toBe(true)
    expect(acceptsState(null, { rev: 1, host: 'b' }, 'c')).toBe(false)
    expect(acceptsState({ rev: 5, host: 'b' }, { rev: 4, host: 'c' }, 'c')).toBe(false)
    expect(acceptsState({ rev: 5, host: 'b' }, { rev: 6, host: 'c' }, 'c')).toBe(true)
    // Re-sent state (answer to a hello).
    expect(acceptsState({ rev: 5, host: 'b' }, { rev: 5, host: 'b' }, 'b')).toBe(true)
  })

  it('settles two hosts that started at once', () => {
    expect(acceptsState({ rev: 1, host: 'b' }, { rev: 1, host: 'a' }, 'a')).toBe(true)
    expect(acceptsState({ rev: 1, host: 'a' }, { rev: 1, host: 'b' }, 'b')).toBe(false)
  })

  it('takes ticks only for the current state', () => {
    expect(acceptsTick({ rev: 3, host: 'a' }, { rev: 3, host: 'a' }, 'a')).toBe(true)
    expect(acceptsTick({ rev: 3, host: 'a' }, { rev: 2, host: 'a' }, 'a')).toBe(false)
    expect(acceptsTick({ rev: 3, host: 'a' }, { rev: 3, host: 'b' }, 'b')).toBe(false)
    expect(acceptsTick(null, { rev: 3, host: 'a' }, 'a')).toBe(false)
  })

  it('finds what a losing host queued', () => {
    const mine = playing(['x', 'y'])
    const winner = playing(['z', 'y'])
    expect(lostItems(mine, winner).map((i) => i.id)).toEqual(['x'])
  })
})

describe('timing', () => {
  it('moves the position only while playing', () => {
    expect(expectedPosition({ playing: true, positionS: 10 }, 2500)).toBe(12.5)
    expect(expectedPosition({ playing: false, positionS: 10 }, 2500)).toBe(10)
  })

  it('seeks only past the drift limit', () => {
    expect(needsSeek(10, 11)).toBe(false)
    expect(needsSeek(10, 12)).toBe(true)
  })

  it('formats times', () => {
    expect(formatTime(5)).toBe('0:05')
    expect(formatTime(213.9)).toBe('3:33')
    expect(formatTime(3723)).toBe('1:02:03')
  })
})

describe('advance', () => {
  it('goes round the queue while repeating', () => {
    const p = { ...playing(['1', '2'], 1, 190), repeat: true }
    expect(advance(p, 30)).toMatchObject({ index: 0, playing: true, positionS: 20 })
    expect(advance({ ...playing(['1'], 0, 0), repeat: true }, 450)).toMatchObject({
      index: 0,
      positionS: 50,
    })
  })

  it('moves the position along the queue as the host would have', () => {
    const p = playing(['1', '2', '3'], 0, 190)
    expect(advance(p, 5)).toMatchObject({ index: 0, positionS: 195 })
    expect(advance(p, 30)).toMatchObject({ index: 1, positionS: 20, playing: true })
    expect(advance(p, 400)).toMatchObject({ index: 2, positionS: 190 })
  })

  it('stops past the end of the queue', () => {
    expect(advance(playing(['1'], 0, 190), 60)).toMatchObject({ index: 1, playing: false })
  })

  it('leaves paused rooms and live streams where they are', () => {
    const paused = { ...playing(['1'], 0, 50), playing: false }
    expect(advance(paused, 600)).toBe(paused)
    const live = { ...playing(['1']), queue: [item('1', { durationS: 0 })] }
    expect(advance(live, 600)).toMatchObject({ index: 0, positionS: 610 })
  })
})
