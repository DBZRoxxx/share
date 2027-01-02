import type { TableDetail } from '@share/shared/table'
import { useCall, type CallTarget } from '@/stores/call'
import { useTables } from '@/stores/tables'

/**
 * Who sees and controls the music of a call: at a mesa, its Mestre; in a voice
 * channel, everyone. `unknown` until the mesa loads (see `useTableIsolation`,
 * which keeps asking for it).
 */
export type Controllers = readonly string[] | 'everyone' | 'unknown'

const tableOf = (target: CallTarget | null) =>
  target?.channelKind === 'table' ? target.channelId : null

const mestresOf = (table: TableDetail) =>
  table.members.filter((m) => m.tag === 'mestre').map((m) => m.userId)

export function musicControllers(tableId: string | null): Controllers {
  if (!tableId) return 'everyone'
  const table = useTables.getState().details[tableId]
  return table ? mestresOf(table) : 'unknown'
}

/** Whether this person sees what plays in the current call and controls it. */
export function useMusicControl(): boolean {
  const tableId = useCall((s) => tableOf(s.target))
  return useTables((s) => !tableId || s.details[tableId]?.me?.tag === 'mestre')
}
