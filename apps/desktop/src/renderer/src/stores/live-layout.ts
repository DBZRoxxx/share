import {
  EMPTY_LIVE_LAYOUT,
  setBorder,
  type LiveLayout,
  type LiveTile,
} from '@share/shared/live-layout'
import { toast } from 'sonner'
import { create } from 'zustand'
import { portalApi } from '@/lib/portal-api'

/** Waits this long after the last change before saving, so a burst of moves is one request. */
const SAVE_DELAY = 500

/**
 * The user's Modo Live per voice channel: whether it is on, where they pinned
 * each tile, each tile's border color and the wallpaper. Saved on the account
 * (apps/web/app/api/channels/[cid]/layout), so it comes back the same on any
 * computer. Only the user sees it.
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
  /** A tile's border color (`#rrggbb`), or `null` for none. `present`: the tiles in the call now. */
  setBorder: (channelId: string, key: string, color: string | null, present: string[]) => void
  /**
   * The wallpaper's URL once the server stored it (portalApi.uploadLiveBackground
   * / removeLiveBackground), so this only updates the screen.
   */
  setBackground: (channelId: string, url: string | null) => void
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
      const { live, tiles, borders } = layout
      portalApi.saveLiveLayout(channelId, { live, tiles, borders }).catch((e: unknown) => {
        toast.error(e instanceof Error ? e.message : 'Não deu para salvar o Modo Live.')
      })
    }, SAVE_DELAY),
  )
}

export const useLiveLayout = create<LiveLayoutState>()((set, get) => {
  /** Changes one channel's layout (starting from `fallback` when there is none yet). */
  const patch = (
    channelId: string,
    change: (current: LiveLayout) => Partial<LiveLayout>,
    fallback: LiveLayout = EMPTY_LIVE_LAYOUT,
  ) => {
    const current = get().byChannel[channelId] ?? fallback
    set((s) => ({
      byChannel: { ...s.byChannel, [channelId]: { ...current, ...change(current) } },
    }))
  }
  return {
    byChannel: {},
    loaded: {},
    load: async (channelId) => {
      try {
        // Older servers answer without colors or wallpaper.
        const layout = { ...EMPTY_LIVE_LAYOUT, ...(await portalApi.liveLayout(channelId)) }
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
      patch(channelId, () => ({ live }))
      scheduleSave(channelId)
    },
    setTiles: (channelId, tiles) => {
      patch(channelId, () => ({ tiles }), { ...EMPTY_LIVE_LAYOUT, live: true })
      scheduleSave(channelId)
    },
    setBorder: (channelId, key, color, present) => {
      patch(channelId, (c) => ({ borders: setBorder(c.borders, key, color, present) }), {
        ...EMPTY_LIVE_LAYOUT,
        live: true,
      })
      scheduleSave(channelId)
    },
    setBackground: (channelId, url) => {
      patch(channelId, () => ({ background: url }), { ...EMPTY_LIVE_LAYOUT, live: true })
    },
  }
})

/** Whether Modo Live is on in this channel (never in calls without one). */
export const isLive = (channelId: string | undefined) =>
  !!channelId && !!useLiveLayout.getState().byChannel[channelId]?.live
