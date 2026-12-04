import type { LiveLayout, LiveTile } from '@share/shared/live-layout'
import { toast } from 'sonner'
import { create } from 'zustand'
import { portalApi } from '@/lib/portal-api'

/** Waits this long after the last change before saving, so a burst of moves is one request. */
const SAVE_DELAY = 500

/**
 * The user's Modo Live per voice channel: whether it is on and where they
 * pinned each tile. Saved on the account (apps/web/app/api/channels/[cid]/layout),
 * so it comes back the same on any computer. Only the user sees it.
 */
interface LiveLayoutState {
  byChannel: Record<string, LiveLayout>
  /**
   * Channels whose saved layout arrived. Until then Modo Live can't be turned
   * on, so an empty layout never overwrites the saved one.
   */
  loaded: Record<string, true>
  load: (channelId: string) => Promise<void>
  setLive: (channelId: string, live: boolean) => void
  setTiles: (channelId: string, tiles: LiveTile[]) => void
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()

function scheduleSave(channelId: string) {
  clearTimeout(timers.get(channelId))
  timers.set(
    channelId,
    setTimeout(() => {
      timers.delete(channelId)
      const layout = useLiveLayout.getState().byChannel[channelId]
      if (!layout) return
      portalApi.saveLiveLayout(channelId, layout).catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : 'Não deu para salvar o Modo Live.')
      })
    }, SAVE_DELAY),
  )
}

export const useLiveLayout = create<LiveLayoutState>()((set, get) => ({
  byChannel: {},
  loaded: {},
  load: async (channelId) => {
    try {
      const layout = await portalApi.liveLayout(channelId)
      // A change made meanwhile wins over what the server had.
      if (timers.has(channelId)) return
      set((s) => ({
        byChannel: { ...s.byChannel, [channelId]: layout },
        loaded: { ...s.loaded, [channelId]: true },
      }))
    } catch {
      // Keep what we have; the stage works without a saved layout.
    }
  },
  setLive: (channelId, live) => {
    const current = get().byChannel[channelId] ?? { live: false, tiles: [] }
    set((s) => ({ byChannel: { ...s.byChannel, [channelId]: { ...current, live } } }))
    scheduleSave(channelId)
  },
  setTiles: (channelId, tiles) => {
    const current = get().byChannel[channelId] ?? { live: true, tiles: [] }
    set((s) => ({ byChannel: { ...s.byChannel, [channelId]: { ...current, tiles } } }))
    scheduleSave(channelId)
  },
}))

/** Whether Modo Live is on in this channel (never in calls without one). */
export const isLive = (channelId: string | undefined) =>
  !!channelId && !!useLiveLayout.getState().byChannel[channelId]?.live
