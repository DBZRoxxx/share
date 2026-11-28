import type { FriendState } from '@share/shared/social'

/** A pair stored once: the smaller id first. */
export function pair(a: string, b: string): { userLow: string; userHigh: string } {
  return a < b ? { userLow: a, userHigh: b } : { userLow: b, userHigh: a }
}

export interface PairFacts {
  /** The friendships row of the pair, if any. */
  row: { requestedBy: string; status: 'pending' | 'accepted' } | null
  iBlocked: boolean
  blockedMe: boolean
}

/** Where `me` stands with the other person. */
export function friendState(me: string, facts: PairFacts): FriendState {
  if (facts.iBlocked) return 'blocked'
  if (facts.blockedMe) return 'blocked-by'
  if (!facts.row) return 'none'
  if (facts.row.status === 'accepted') return 'friends'
  return facts.row.requestedBy === me ? 'outgoing' : 'incoming'
}

export type RequestOutcome =
  | 'self'
  | 'blocked'
  | 'already-friends'
  | 'already-asked'
  /** They had asked me: asking back accepts. */
  | 'accept'
  | 'create'

/** What "add companheiro" does between `me` and `other`. */
export function requestOutcome(me: string, other: string, facts: PairFacts): RequestOutcome {
  if (me === other) return 'self'
  const state = friendState(me, facts)
  if (state === 'blocked' || state === 'blocked-by') return 'blocked'
  if (state === 'friends') return 'already-friends'
  if (state === 'outgoing') return 'already-asked'
  if (state === 'incoming') return 'accept'
  return 'create'
}

/**
 * Sussurros are for companheiros and people who share a Portal; never across
 * a block, in either direction.
 */
export function canWhisper(facts: { friends: boolean; sharePortal: boolean; blocked: boolean }) {
  return !facts.blocked && (facts.friends || facts.sharePortal)
}
