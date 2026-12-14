import type {
  PortalChannel,
  PortalMember,
  PortalSummary,
  PortalsResponse,
  VoiceParticipant,
} from '@share/shared/portal'
import { create } from 'zustand'
import { portalApi } from '@/lib/portal-api'

export { portalMentions, unreadMentions } from './unseen-logic'

/**
 * The Portais the user belongs to, kept current by /api/realtime events (see
 * portal/live.ts) with a slow poll as the safety net.
 */
interface PortalsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
  portals: PortalSummary[]
  pending: PortalsResponse['pending']
  /** Who is in each voice channel, by channel id. */
  voice: Record<string, VoiceParticipant[]>
  /** Members per Portal, loaded when a Portal is open. */
  members: Record<string, PortalMember[]>
  load: () => Promise<void>
  refreshPortal: (portalId: string) => Promise<void>
  loadMembers: (portalId: string) => Promise<void>
  refreshVoice: (portalId: string) => Promise<void>
  /** The newest message seq of a channel is now at least `seq`. */
  bumpChannel: (channelId: string, seq: number) => void
  /** The user has seen a text channel up to `seq`. */
  markRead: (channelId: string, seq: number) => void
  /** A new message in a channel mentions the user. */
  addMention: (channelId: string, seq: number) => void
  /** The user read a voice channel's chat: its mentions are gone. */
  clearMentions: (channelId: string) => void
  upsert: (portal: PortalSummary) => void
  drop: (portalId: string) => void
  reset: () => void
}

const initial = {
  status: 'idle' as const,
  error: null,
  portals: [],
  pending: [],
  voice: {},
  members: {},
}

const byName = (a: PortalSummary, b: PortalSummary) => a.name.localeCompare(b.name)

export const usePortals = create<PortalsState>()((set, get) => ({
  ...initial,

  load: async () => {
    if (get().status === 'idle') set({ status: 'loading' })
    try {
      const res = await portalApi.list()
      set({
        status: 'ready',
        error: null,
        portals: res.portals.map((p) => keepNewerSeqs(p, get().portals)),
        pending: res.pending,
        voice: res.voice,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      set((s) => (s.status === 'ready' ? s : { status: 'error', error: message }))
    }
  },

  refreshPortal: async (portalId) => {
    try {
      const { portal } = await portalApi.get(portalId)
      get().upsert(portal)
    } catch {
      // Gone or no longer a member: the full list tells.
      await get().load()
    }
  },

  loadMembers: async (portalId) => {
    try {
      const { members } = await portalApi.members(portalId)
      set((s) => ({ members: { ...s.members, [portalId]: members } }))
    } catch (error) {
      console.warn('[portals] members failed', error)
    }
  },

  refreshVoice: async (portalId) => {
    try {
      const { channels } = await portalApi.voice(portalId)
      const ids = new Set(
        get()
          .portals.find((p) => p.id === portalId)
          ?.channels.map((c) => c.id) ?? [],
      )
      set((s) => {
        const voice = Object.fromEntries(Object.entries(s.voice).filter(([id]) => !ids.has(id)))
        return { voice: { ...voice, ...channels } }
      })
    } catch (error) {
      console.warn('[portals] voice failed', error)
    }
  },

  bumpChannel: (channelId, seq) =>
    set((s) => {
      let changed = false
      const portals = s.portals.map((p) => {
        if (!p.channels.some((c) => c.id === channelId && c.lastSeq < seq)) return p
        changed = true
        return {
          ...p,
          channels: p.channels.map((c) => (c.id === channelId ? { ...c, lastSeq: seq } : c)),
        }
      })
      return changed ? { portals } : s
    }),

  markRead: (channelId, seq) =>
    set((s) => {
      let changed = false
      const portals = s.portals.map((p) => {
        if (!p.channels.some((c) => c.id === channelId) || (p.reads[channelId] ?? 0) >= seq) {
          return p
        }
        changed = true
        return { ...p, reads: { ...p.reads, [channelId]: seq } }
      })
      return changed ? { portals } : s
    }),

  addMention: (channelId, seq) =>
    set((s) => {
      let changed = false
      const portals = s.portals.map((p) => {
        if (!p.channels.some((c) => c.id === channelId)) return p
        const known = p.mentions?.[channelId] ?? []
        if (known.includes(seq) || (p.reads[channelId] ?? 0) >= seq) return p
        changed = true
        return {
          ...p,
          mentions: { ...p.mentions, [channelId]: [...known, seq].sort((a, b) => a - b) },
        }
      })
      return changed ? { portals } : s
    }),

  clearMentions: (channelId) =>
    set((s) => {
      let changed = false
      const portals = s.portals.map((p) => {
        if (!p.mentions?.[channelId]?.length) return p
        changed = true
        const { [channelId]: _cleared, ...mentions } = p.mentions
        return { ...p, mentions }
      })
      return changed ? { portals } : s
    }),

  upsert: (portal) =>
    set((s) => {
      const merged = keepNewerSeqs(portal, s.portals)
      const others = s.portals.filter((p) => p.id !== portal.id)
      return { portals: [...others, merged].sort(byName), status: 'ready' }
    }),

  drop: (portalId) =>
    set((s) => ({
      portals: s.portals.filter((p) => p.id !== portalId),
      pending: s.pending.filter((p) => p.id !== portalId),
    })),

  reset: () => set(initial),
}))

/** A refetch must not move a channel's seq or read position back (realtime got there first). */
function keepNewerSeqs(fresh: PortalSummary, current: PortalSummary[]): PortalSummary {
  const old = current.find((p) => p.id === fresh.id)
  if (!old) return fresh
  const oldSeq = new Map(old.channels.map((c) => [c.id, c.lastSeq]))
  const reads = { ...fresh.reads }
  for (const [id, seq] of Object.entries(old.reads)) reads[id] = Math.max(reads[id] ?? 0, seq)
  // Mentions seen live and not in the refetch yet are kept (read ones drop out by seq anyway).
  // A voice channel's have no read seq (reading its chat deletes them): the server's stand.
  const voice = new Set(fresh.channels.filter((c) => c.kind === 'voice').map((c) => c.id))
  const mentions: Record<string, number[]> = { ...fresh.mentions }
  for (const [id, seqs] of Object.entries(old.mentions ?? {})) {
    if (voice.has(id)) continue
    mentions[id] = [...new Set([...(mentions[id] ?? []), ...seqs])].sort((a, b) => a - b)
  }
  return {
    ...fresh,
    mentions,
    channels: fresh.channels.map((c) => ({
      ...c,
      lastSeq: Math.max(c.lastSeq, oldSeq.get(c.id) ?? 0),
    })),
    reads,
  }
}

export function findChannel(
  channelId: string,
): { portal: PortalSummary; channel: PortalChannel } | null {
  for (const portal of usePortals.getState().portals) {
    const channel = portal.channels.find((c) => c.id === channelId)
    if (channel) return { portal, channel }
  }
  return null
}

/** True when a text channel has messages the user has not seen. */
export const isUnread = (portal: PortalSummary, channel: PortalChannel) =>
  channel.kind !== 'voice' && channel.lastSeq > (portal.reads[channel.id] ?? 0)

export const portalHasUnread = (portal: PortalSummary) =>
  portal.channels.some((c) => isUnread(portal, c))
