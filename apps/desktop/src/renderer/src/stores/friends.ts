import type { DmThread, FriendsResponse, UserCard } from '@share/shared/social'
import { create } from 'zustand'
import { socialApi } from '@/lib/social-api'
import { useAuth } from './auth'
import { useAvatars } from './avatars'
import { mergeSeqs, readUpTo, threadUnread, withUnread } from './unseen-logic'

export { threadUnread, threadUnreadCount } from './unseen-logic'

/**
 * Amigos, requests and Sussurros, kept current by the user's realtime
 * channel (portal/live.ts) and a slow poll.
 */
interface FriendsState {
  status: 'idle' | 'ready' | 'error'
  friends: FriendsResponse['friends']
  incoming: FriendsResponse['incoming']
  outgoing: FriendsResponse['outgoing']
  blocked: FriendsResponse['blocked']
  /** Sussurros, newest activity first. */
  threads: DmThread[]
  /** Profile cards opened recently, by user id. */
  cards: Record<string, UserCard>
  /** Friend requests received that the user has already seen (requestKey), on this computer. */
  seenRequests: string[]
  load: () => Promise<void>
  loadThreads: () => Promise<void>
  loadCard: (userId: string) => Promise<UserCard | null>
  /** Opens (creating if needed) the Sussurro with someone. */
  openThread: (userId: string) => Promise<DmThread>
  bumpThread: (channelId: string, seq: number) => void
  /** Messages from the other person arrived (seqs): they count until read. */
  addUnread: (channelId: string, seqs: number[]) => void
  markRead: (channelId: string, seq: number) => void
  /** Accepts a message request (it joins Mensagens diretas) or refuses it (it goes away). */
  respond: (channelId: string, state: 'accepted' | 'ignored') => Promise<void>
  /** Every friend request received so far counts as seen. */
  markRequestsSeen: () => void
  reset: () => void
}

const initial = {
  status: 'idle' as const,
  friends: [],
  incoming: [],
  outgoing: [],
  blocked: [],
  threads: [],
  cards: {},
  seenRequests: [] as string[],
}

export const useFriends = create<FriendsState>()((set, get) => ({
  ...initial,

  load: async () => {
    try {
      const res = await socialApi.friends()
      rememberAvatars([...res.friends, ...res.incoming, ...res.outgoing])
      set({ ...res, status: 'ready', seenRequests: readSeenRequests() })
    } catch (error) {
      console.warn('[friends] load failed', error)
      set((s) => (s.status === 'ready' ? s : { status: 'error' }))
    }
  },

  loadThreads: async () => {
    try {
      const { threads } = await socialApi.dms()
      rememberAvatars(threads.map((t) => t.other))
      set((s) => ({ threads: threads.map((t) => keepNewer(t, s.threads)) }))
    } catch (error) {
      console.warn('[friends] threads failed', error)
    }
  },

  loadCard: async (userId) => {
    try {
      const card = await socialApi.card(userId)
      set((s) => ({ cards: { ...s.cards, [userId]: card } }))
      return card
    } catch {
      return null
    }
  },

  openThread: async (userId) => {
    const known = get().threads.find((t) => t.other.id === userId)
    if (known) return known
    const thread = await socialApi.openDm(userId)
    set((s) => ({
      threads: [thread, ...s.threads.filter((t) => t.channelId !== thread.channelId)],
    }))
    return thread
  },

  bumpThread: (channelId, seq) =>
    set((s) => {
      const thread = s.threads.find((t) => t.channelId === channelId)
      if (!thread || thread.lastSeq >= seq) return s
      // Newest activity first.
      const bumped = { ...thread, lastSeq: seq, lastAt: new Date().toISOString() }
      return { threads: [bumped, ...s.threads.filter((t) => t !== thread)] }
    }),

  addUnread: (channelId, seqs) =>
    set((s) => {
      const thread = s.threads.find((t) => t.channelId === channelId)
      const next = thread && withUnread(thread, seqs)
      if (!next || next === thread) return s
      return { threads: s.threads.map((t) => (t === thread ? next : t)) }
    }),

  markRead: (channelId, seq) =>
    set((s) => {
      const thread = s.threads.find((t) => t.channelId === channelId)
      if (!thread || thread.readSeq >= seq) return s
      return {
        threads: s.threads.map((t) => (t === thread ? readUpTo(t, seq) : t)),
      }
    }),

  respond: async (channelId, state) => {
    set((s) => ({
      threads:
        state === 'ignored'
          ? s.threads.filter((t) => t.channelId !== channelId)
          : s.threads.map((t) => (t.channelId === channelId ? { ...t, request: false } : t)),
    }))
    try {
      await socialApi.respondDm(channelId, state)
    } finally {
      void get().loadThreads()
    }
  },

  markRequestsSeen: () => {
    const { incoming, seenRequests } = get()
    // Only the pending requests: keys of answered ones would pile up for nothing.
    const keys = incoming.map(requestKey)
    if (keys.length === seenRequests.length && keys.every((k) => seenRequests.includes(k))) return
    set({ seenRequests: keys })
    writeSeenRequests(keys)
  },

  reset: () => set(initial),
}))

/**
 * One friend request: who asked and when, so a request refused and sent again
 * is new. Older servers don't send `requestedAt`.
 */
export const requestKey = (u: { id: string; requestedAt?: string }) =>
  `${u.id}:${u.requestedAt ?? ''}`

export const requestUnseen = (u: FriendsResponse['incoming'][number], seen: string[]) =>
  !seen.includes(requestKey(u))

const seenRequestsKey = () => {
  const id = useAuth.getState().profile?.id
  return id ? `share-seen-requests:${id}` : null
}

function readSeenRequests(): string[] {
  const key = seenRequestsKey()
  if (!key) return []
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

function writeSeenRequests(keys: string[]) {
  const key = seenRequestsKey()
  if (key) localStorage.setItem(key, JSON.stringify(keys))
}

/** A refetch must not move a thread's seqs back (realtime got there first). */
function keepNewer(fresh: DmThread, current: DmThread[]): DmThread {
  const old = current.find((t) => t.channelId === fresh.channelId)
  if (!old) return fresh
  const readSeq = Math.max(fresh.readSeq, old.readSeq)
  // Messages seen live and not in the refetch yet are kept; read ones drop out.
  const unread =
    fresh.unread || old.unread
      ? mergeSeqs(fresh.unread ?? [], old.unread ?? [], readSeq)
      : undefined
  return {
    ...fresh,
    unread,
    lastSeq: Math.max(fresh.lastSeq, old.lastSeq),
    readSeq,
    lastAt: latest(fresh.lastAt, old.lastAt),
  }
}

function latest(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null
  if (!b) return a
  return a > b ? a : b
}

/** Chat messages and tiles show these people's photos too. */
function rememberAvatars(people: { id: string; avatarUrl: string | null }[]) {
  const { set } = useAvatars.getState()
  for (const p of people) set(p.id, p.avatarUrl)
}

/**
 * Who the Sussurro with the newest message is with (message requests left
 * out), or null when there is none yet.
 */
export function lastWhisperUserId(): string | null {
  let best: DmThread | null = null
  for (const t of useFriends.getState().threads) {
    if (t.request || t.lastSeq === 0) continue
    // Threads come newest first; a known time can still move one ahead.
    if (!best || (t.lastAt && (!best.lastAt || t.lastAt > best.lastAt))) best = t
  }
  return best?.other.id ?? null
}

/** Solicitações: friend requests received plus message requests. */
export const useRequestCount = () =>
  useFriends((s) => s.incoming.length + s.threads.filter((t) => t.request).length)

/** Badge on "Amigos": Solicitações plus Sussurros with news. */
export const useSocialBadge = () =>
  useFriends(
    (s) => s.incoming.length + s.threads.filter((t) => t.request || threadUnread(t)).length,
  )
