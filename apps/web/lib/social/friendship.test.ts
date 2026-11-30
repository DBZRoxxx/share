import { describe, expect, it } from 'vitest'
import { canWhisper, friendState, pair, requestOutcome, type PairFacts } from './friendship'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const none: PairFacts = { row: null, iBlocked: false, blockedMe: false }

describe('friendship', () => {
  it('stores pairs in order', () => {
    expect(pair(B, A)).toEqual({ userLow: A, userHigh: B })
    expect(pair(A, B)).toEqual({ userLow: A, userHigh: B })
  })

  it('knows who asked', () => {
    const asked = { ...none, row: { requestedBy: A, status: 'pending' as const } }
    expect(friendState(A, asked)).toBe('outgoing')
    expect(friendState(B, asked)).toBe('incoming')
    expect(friendState(A, { ...none, row: { requestedBy: B, status: 'accepted' } })).toBe('friends')
    expect(friendState(A, none)).toBe('none')
  })

  it('blocks win over everything', () => {
    const friends = { requestedBy: A, status: 'accepted' as const }
    expect(friendState(A, { row: friends, iBlocked: true, blockedMe: false })).toBe('blocked')
    expect(friendState(A, { row: friends, iBlocked: false, blockedMe: true })).toBe('blocked-by')
  })

  it('decides what a request does', () => {
    expect(requestOutcome(A, A, none)).toBe('self')
    expect(requestOutcome(A, B, none)).toBe('create')
    expect(requestOutcome(A, B, { ...none, row: { requestedBy: B, status: 'pending' } })).toBe(
      'accept',
    )
    expect(requestOutcome(A, B, { ...none, row: { requestedBy: A, status: 'pending' } })).toBe(
      'already-asked',
    )
    expect(requestOutcome(A, B, { ...none, row: { requestedBy: B, status: 'accepted' } })).toBe(
      'already-friends',
    )
    expect(requestOutcome(A, B, { ...none, blockedMe: true })).toBe('blocked')
  })

  it('lets companheiros and Portal mates whisper, never across a block', () => {
    expect(canWhisper({ friends: true, sharePortal: false, blocked: false })).toBe(true)
    expect(canWhisper({ friends: false, sharePortal: true, blocked: false })).toBe(true)
    expect(canWhisper({ friends: false, sharePortal: false, blocked: false })).toBe(false)
    expect(canWhisper({ friends: true, sharePortal: true, blocked: true })).toBe(false)
  })
})
