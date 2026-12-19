import { create } from 'zustand'

/** How the mesa is laid out on this computer (not shared with anyone). */
interface TableUiState {
  /**
   * The mesa in full screen: players in a column on the left, the map as big
   * as it gets in the middle, the Mestre and Tavernly's panel on the right.
   */
  fullscreen: boolean
  /** Tavernly's side panel (chat, dice, sheet) closed by the user, by mesa (open by default). */
  asideHidden: Record<string, boolean>
  setFullscreen: (on: boolean) => void
  setAsideHidden: (channelId: string, hidden: boolean) => void
}

export const useTableUi = create<TableUiState>()((set) => ({
  fullscreen: false,
  asideHidden: {},
  setFullscreen: (fullscreen) => set({ fullscreen }),
  setAsideHidden: (channelId, hidden) =>
    set((s) => ({ asideHidden: { ...s.asideHidden, [channelId]: hidden } })),
}))
