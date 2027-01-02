import { useMusicControl } from '@/music/music-control'
import { useRoomUi } from '@/room/room-ui'
import { useTableUi } from '@/stores/table-ui'

/**
 * The mesa's side panel (its chat), driven from the mesa itself and from the
 * mesa's row in the sidebar. The music panel takes its place while open.
 */
export function showAside(channelId: string) {
  useRoomUi.getState().setMusicOpen(false)
  useTableUi.getState().setAsideHidden(channelId, false)
}

export function hideAside(channelId: string) {
  useTableUi.getState().setAsideHidden(channelId, true)
}

/** Whether the music panel shows: at a mesa, only its Mestre has it. */
export function useMusicOpen(): boolean {
  const control = useMusicControl()
  const open = useRoomUi((s) => s.musicOpen)
  return control && open
}

/** Whether the mesa's side panel shows. */
export function useAsideOpen(channelId: string): boolean {
  const music = useMusicOpen()
  const hidden = useTableUi((s) => !!s.asideHidden[channelId])
  return !music && !hidden
}
