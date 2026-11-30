import type { DmThread, FriendsResponse, UserCard } from '@share/shared/social'
import { create } from 'zustand'
import { socialApi } from '@/lib/social-api'
import { useAvatars } from './avatars'

/**
 * Companheiros, requests and Sussurros, kept current by the user's realtime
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
  load: () => Promise<void>
  loadThreads: () => Promise<void>
  loadCard: (userId: string) => Promise<UserCard | null>
  /** Opens (creating if needed) the Sussurro with someone. */
  openThread: (userId: string) => Promise<DmThread>
  bumpThread: (channelId: string, seq: number) => void
  markRead: (channelId: string, seq: number) => void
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
}

export const useFriends = create<FriendsState>()((set, get) => ({
  ...initial,

  load: async () => {
    try {
      const res = await socialApi.friends()
      rememberAvatars([...res.friends, ...res.incoming, ...res.outgoing])
      set({ ...res, status: 'ready' })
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
      return {
        threads: [{ ...thread, lastSeq: seq }, ...s.threads.filter((t) => t !== thread)],
      }
    }),

  markRead: (channelId, seq) =>
    set((s) => {
      const thread = s.threads.find((t) => t.channelId === channelId)
      if (!thread || thread.readSeq >= seq) return s
      return {
        threads: s.threads.map((t) => (t === thread ? { ...t, readSeq: seq } : t)),
      }
    }),

  reset: () => set(initial),
}))

/** A refetch must not move a thread's seqs back (realtime got there first). */
function keepNewer(fresh: DmThread, current: DmThread[]): DmThread {
  const old = current.find((t) => t.channelId === fresh.channelId)
  if (!old) return fresh
  return {
    ...fresh,
    lastSeq: Math.max(fresh.lastSeq, old.lastSeq),
    readSeq: Math.max(fresh.readSeq, old.readSeq),
  }
}

/** Chat messages and tiles show these people's photos too. */
function rememberAvatars(people: { id: string; avatarUrl: string | null }[]) {
  const { set } = useAvatars.getState()
  for (const p of people) set(p.id, p.avatarUrl)
}

export const threadUnread = (t: DmThread) => t.lastSeq > t.readSeq

/** Badge on "Companheiros": requests waiting plus Sussurros with news. */
export const useSocialBadge = () =>
  useFriends((s) => s.incoming.length + s.threads.filter(threadUnread).length)
