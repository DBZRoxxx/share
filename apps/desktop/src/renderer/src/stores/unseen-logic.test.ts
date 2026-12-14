import type { PortalSummary } from '@share/shared/portal'
import type { DmThread } from '@share/shared/social'
import { describe, expect, it } from 'vitest'
import {
  badgeText,
  mergeSeqs,
  readUpTo,
  threadUnreadCount,
  unseenCount,
  withUnread,
} from './unseen-logic'

const portal = (reads: Record<string, number>, mentions: Record<string, number[]>): PortalSummary =>
  ({
    id: 'p1',
    channels: [
      { id: 'c1', kind: 'text', lastSeq: 20 },
      { id: 'c2', kind: 'text', lastSeq: 20 },
      { id: 'v1', kind: 'voice', lastSeq: 0 },
    ],
    reads,
    mentions,
  }) as unknown as PortalSummary

const thread = (over: Partial<DmThread>): DmThread =>
  ({ channelId: 'd1', lastSeq: 0, readSeq: 0, ...over }) as DmThread

describe('threadUnreadCount', () => {
  it('counts the messages after what was read', () => {
    expect(threadUnreadCount(thread({ lastSeq: 9, readSeq: 4, unread: [3, 5, 7, 9] }))).toBe(3)
  })

  it('is 0 once everything was read', () => {
    expect(threadUnreadCount(thread({ lastSeq: 9, readSeq: 9, unread: [5, 9] }))).toBe(0)
  })

  it('ignores reactions and edits (they never enter the list)', () => {
    expect(threadUnreadCount(thread({ lastSeq: 12, readSeq: 4, unread: [5] }))).toBe(1)
  })

  it('counts a thread with news as one when an older server sends no list', () => {
    expect(threadUnreadCount(thread({ lastSeq: 9, readSeq: 4 }))).toBe(1)
    expect(threadUnreadCount(thread({ lastSeq: 9, readSeq: 9 }))).toBe(0)
  })
})

describe('withUnread', () => {
  it('adds new seqs in order, without repeats', () => {
    const t = withUnread(thread({ readSeq: 2, unread: [5] }), [7, 5, 6])
    expect(t.unread).toEqual([5, 6, 7])
  })

  it('leaves out what was already read', () => {
    const before = thread({ readSeq: 8, unread: [] })
    expect(withUnread(before, [3, 8])).toBe(before)
  })

  it('starts the list on a thread that had none', () => {
    expect(withUnread(thread({}), [1]).unread).toEqual([1])
  })

  it('drops seqs read since, so the list does not keep growing', () => {
    const t = withUnread(thread({ readSeq: 6, unread: [2, 4, 7] }), [9])
    expect(t.unread).toEqual([7, 9])
  })
})

describe('readUpTo', () => {
  it('moves the read point and drops what is behind it', () => {
    const t = readUpTo(thread({ readSeq: 2, unread: [3, 5, 8] }), 5)
    expect(t.readSeq).toBe(5)
    expect(t.unread).toEqual([8])
  })

  it('keeps an older server without a list as it is', () => {
    expect(readUpTo(thread({ readSeq: 2 }), 5).unread).toBeUndefined()
  })
})

describe('mergeSeqs', () => {
  it('joins a refetch with what arrived live', () => {
    expect(mergeSeqs([4, 6], [6, 9], 0)).toEqual([4, 6, 9])
  })

  it('leaves out what was read', () => {
    expect(mergeSeqs([4, 6], [6, 9], 6)).toEqual([9])
  })
})

describe('unseenCount', () => {
  it('adds unread mentions (@here included), Sussurro messages and call mentions', () => {
    const portals = [portal({ c1: 10 }, { c1: [8, 12], c2: [3] })]
    const threads = [
      thread({ channelId: 'd1', lastSeq: 9, readSeq: 4, unread: [5, 6] }),
      thread({ channelId: 'd2', lastSeq: 3, readSeq: 3, unread: [3] }),
    ]
    // c1: 12 (8 was read) · c2: 3 · d1: 2 · call: 1
    expect(unseenCount(portals, threads, 1)).toBe(5)
  })

  it('counts a message request once, however many messages it has', () => {
    const threads = [
      thread({ channelId: 'r1', lastSeq: 60, request: true, unread: [10, 20, 30, 40] }),
      thread({ channelId: 'r2', lastSeq: 5, readSeq: 5, request: true, unread: [5] }),
    ]
    expect(unseenCount([], threads, 0)).toBe(1)
  })

  it('counts mentions in a voice channel (made outside the call) until they are cleared', () => {
    // A voice chat's seqs are its call's: no read seq, every mention kept counts.
    expect(unseenCount([portal({}, { v1: [1, 2] })], [], 0)).toBe(2)
    expect(unseenCount([portal({}, {})], [], 0)).toBe(0)
  })

  it('is 0 with nothing new', () => {
    expect(unseenCount([portal({}, {})], [thread({})], 0)).toBe(0)
  })
})

describe('badgeText', () => {
  it('stops at 99', () => {
    expect(badgeText(7)).toBe('7')
    expect(badgeText(99)).toBe('99')
    expect(badgeText(100)).toBe('99+')
  })
})
