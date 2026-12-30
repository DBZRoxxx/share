import { useRoomUi } from '@/room/room-ui'
import { useTableUi, type TableTab } from '@/stores/table-ui'

/**
 * The mesa's side panel (Chat, Dados, Ficha), driven from the mesa itself and
 * from the mesa's row in the sidebar. The music panel takes its place while open.
 */
export function showAside(channelId: string, tab: TableTab) {
  useRoomUi.getState().setMusicOpen(false)
  const ui = useTableUi.getState()
  ui.setAsideHidden(channelId, false)
  ui.setTab(channelId, tab)
}

export function hideAside(channelId: string) {
  useTableUi.getState().setAsideHidden(channelId, true)
}

/** The tab showing in the mesa's side panel, or null when it is closed. */
export function useAsideTab(channelId: string): TableTab | null {
  const music = useRoomUi((s) => s.musicOpen)
  const hidden = useTableUi((s) => !!s.asideHidden[channelId])
  const tab = useTableUi((s) => s.tab[channelId] ?? 'chat')
  return music || hidden ? null : tab
}
