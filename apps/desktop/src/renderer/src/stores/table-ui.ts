import type { Room } from 'livekit-client'
import { create } from 'zustand'

export type TableTab = 'chat' | 'dice'

/** The window with a mesa's sheets (sheets/sheets-window.tsx). */
export interface SheetsWindowState {
  channelId: string
  /** The character showing (null: the user's own, or the first). */
  characterId: string | null
  /** In a separate window instead of over the app. */
  popout: boolean
  /** Goes up when asked for again, to bring the separate window to the front. */
  raise: number
}

/** How the mesa is laid out on this computer (not shared with anyone). */
interface TableUiState {
  /**
   * The mesa in full screen: players in a column on the left, the map as big
   * as it gets in the middle, the Mestre and Tavernly's panel on the right.
   */
  fullscreen: boolean
  /** Tavernly's side panel (chat, dice) closed by the user, by mesa (open by default). */
  asideHidden: Record<string, boolean>
  /** What the side panel shows, by mesa (the chat by default). */
  tab: Record<string, TableTab>
  /** The lobby over the game, for this call's room only (joining again lands on the mesa). */
  lobbyRoom: Room | null
  /** The mesa whose "Novo personagem" dialog is open. */
  creating: string | null
  sheets: SheetsWindowState | null
  setFullscreen: (on: boolean) => void
  setAsideHidden: (channelId: string, hidden: boolean) => void
  setTab: (channelId: string, tab: TableTab) => void
  setLobbyRoom: (room: Room | null) => void
  setCreating: (channelId: string | null) => void
  setSheetsPopout: (popout: boolean) => void
}

export const useTableUi = create<TableUiState>()((set) => ({
  fullscreen: false,
  asideHidden: {},
  tab: {},
  lobbyRoom: null,
  creating: null,
  sheets: null,
  setFullscreen: (fullscreen) => set({ fullscreen }),
  setAsideHidden: (channelId, hidden) =>
    set((s) => ({ asideHidden: { ...s.asideHidden, [channelId]: hidden } })),
  setTab: (channelId, tab) => set((s) => ({ tab: { ...s.tab, [channelId]: tab } })),
  setLobbyRoom: (lobbyRoom) => set({ lobbyRoom }),
  setCreating: (creating) => set({ creating }),
  setSheetsPopout: (popout) => set((s) => (s.sheets ? { sheets: { ...s.sheets, popout } } : s)),
}))

/** Shows a mesa's sheets, on one character if given; where they already are when open. */
export function openSheets(channelId: string, characterId: string | null = null) {
  useTableUi.setState(({ sheets }) => ({
    sheets: {
      channelId,
      characterId: characterId ?? (sheets?.channelId === channelId ? sheets.characterId : null),
      popout: sheets?.popout ?? false,
      raise: (sheets?.raise ?? 0) + 1,
    },
  }))
}

export const closeSheets = () => useTableUi.setState({ sheets: null })
