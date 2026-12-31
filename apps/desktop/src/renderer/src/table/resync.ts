import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { useSheets } from '@/stores/sheets'
import { useTableUi } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'
import { useVtt } from '@/stores/vtt'
import { useVttAssets } from '@/stores/vtt-assets'

/** Sheets and characters of a mesa, and its characters open somewhere. */
function reloadSheets(channelId: string) {
  const sheets = useSheets.getState()
  void sheets.loadTableSheets(channelId)
  void sheets.loadTableCharacters(channelId)
  for (const r of Object.values(sheets.characters)) {
    if (r.character.channelId === channelId) void sheets.loadCharacter(r.character.id)
  }
}

/**
 * Catches up on the mesa on screen, the one in the call and the one with its
 * sheets open after realtime
 * events may have been missed. The map's scenes and items catch up in
 * `useVtt.resync`, called with it.
 */
export function resyncTables() {
  const { view } = useNav.getState()
  const ids = new Set([
    view.name === 'portal' ? view.channelId : null,
    useCall.getState().target?.channelId,
    useTableUi.getState().sheets?.channelId,
  ])
  for (const id of ids) {
    const table = id ? useTables.getState().details[id] : undefined
    if (!id || !table) continue
    void useTables.getState().load(id)
    reloadSheets(id)
    if (useVtt.getState().tables[id]) void useVttAssets.getState().load(table.portalId)
  }
}

/**
 * The server shows a mesa differently to its Mestre and Admins (every scene,
 * hidden tokens, everyone's characters): when the user's role changes, what
 * was loaded under the old one is fetched again.
 */
export function watchMyRole(): () => void {
  return useTables.subscribe((s, prev) => {
    for (const [id, table] of Object.entries(s.details)) {
      const before = prev.details[id]
      if (!before || before === table) continue
      if (before.me?.tag === table.me?.tag && before.me?.admin === table.me?.admin) continue
      reloadSheets(id)
      if (useVtt.getState().tables[id]) void useVtt.getState().reload(id)
    }
  })
}
