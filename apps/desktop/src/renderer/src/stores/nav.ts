import { create } from 'zustand'

/**
 * Screens of the signed-in app. A voice call is not a screen: it lives in the
 * call store and keeps going while the user moves between Portais and channels.
 */
export type View =
  | { name: 'portals' }
  | { name: 'newPortal' }
  /** `channelId`: the text or voice channel open in the Portal (null: pick one). */
  | { name: 'portal'; portalId: string; channelId: string | null }
  | { name: 'invite'; code: string }

const LAST_CHANNEL_KEY = 'share-last-channel'

function readLastChannels(): Record<string, string> {
  try {
    return (
      (JSON.parse(localStorage.getItem(LAST_CHANNEL_KEY) ?? '{}') as Record<string, string>) ?? {}
    )
  } catch {
    return {}
  }
}

interface NavState {
  view: View
  /** The channel last open in each Portal, to go back to it. */
  lastChannel: Record<string, string>
  goPortals: () => void
  goNewPortal: () => void
  openPortal: (portalId: string, channelId?: string | null) => void
  openInvite: (code: string) => void
}

export const useNav = create<NavState>()((set, get) => ({
  view: { name: 'portals' },
  lastChannel: readLastChannels(),
  goPortals: () => set({ view: { name: 'portals' } }),
  goNewPortal: () => set({ view: { name: 'newPortal' } }),
  openPortal: (portalId, channelId) => {
    const chosen = channelId ?? get().lastChannel[portalId] ?? null
    set((s) => {
      const lastChannel = chosen ? { ...s.lastChannel, [portalId]: chosen } : s.lastChannel
      if (chosen) localStorage.setItem(LAST_CHANNEL_KEY, JSON.stringify(lastChannel))
      return { view: { name: 'portal', portalId, channelId: chosen }, lastChannel }
    })
  },
  openInvite: (code) => set({ view: { name: 'invite', code } }),
}))

/** The channel on screen, if a Portal is open. */
export function openChannelId(): string | null {
  const { view } = useNav.getState()
  return view.name === 'portal' ? view.channelId : null
}
