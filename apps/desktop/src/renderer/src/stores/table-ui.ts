import type { Room } from 'livekit-client'
import { create } from 'zustand'

export type TableTab = 'chat' | 'dice' | 'sheet'

/** How the mesa is laid out on this computer (not shared with anyone). */
interface TableUiState {
  /**
   * The mesa in full screen: players in a column on the left, the map as big
   * as it gets in the middle, the Mestre and Tavernly's panel on the right.
   */
  fullscreen: boolean
  /** Tavernly's side panel (chat, dice, sheet) closed by the user, by mesa (open by default). */
  asideHidden: Record<string, boolean>
  /** What the side panel shows, by mesa (the chat by default). */
  tab: Record<string, TableTab>
  /** The lobby over the game, for this call's room only (joining again lands on the mesa). */
  lobbyRoom: Room | null
  /** The mesa whose "Novo personagem" dialog is open. */
  creating: string | null
  setFullscreen: (on: boolean) => void
  setAsideHidden: (channelId: string, hidden: boolean) => void
  setTab: (channelId: string, tab: TableTab) => void
  setLobbyRoom: (room: Room | null) => void
  setCreating: (channelId: string | null) => void
}

export const useTableUi = create<TableUiState>()((set) => ({
  fullscreen: false,
  asideHidden: {},
  tab: {},
  lobbyRoom: null,
  creating: null,
  setFullscreen: (fullscreen) => set({ fullscreen }),
  setAsideHidden: (channelId, hidden) =>
    set((s) => ({ asideHidden: { ...s.asideHidden, [channelId]: hidden } })),
  setTab: (channelId, tab) => set((s) => ({ tab: { ...s.tab, [channelId]: tab } })),
  setLobbyRoom: (lobbyRoom) => set({ lobbyRoom }),
  setCreating: (creating) => set({ creating }),
}))
