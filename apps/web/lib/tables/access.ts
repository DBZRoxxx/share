import type { ErrorResponse } from '@share/shared'
import type { TableSeat } from '@share/shared/table'
import type { TableRow } from '@/db/schema'
import { jsonResponse } from '@/lib/http'
import { requireChannel, type ChannelContext } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { seatOf, tableRow } from './store'

export type TableContext = Extract<ChannelContext, { kind: 'portal' }> & {
  table: TableRow
  /** The caller's seat at the mesa; null when they never sat or watched. */
  seat: TableSeat | null
}

/**
 * The signed-in caller, the mesa and their seat at it. Any active member of
 * the Portal reaches the mesa (they join as Espectador on first entry); others
 * get a 404 like any channel.
 */
export async function requireTable(
  request: Request,
  channelId: string,
  cors: Record<string, string>,
): Promise<TableContext | Response> {
  const ctx = await requireChannel(request, channelId, cors, canView)
  if (ctx instanceof Response) return ctx
  const missing = () =>
    jsonResponse<ErrorResponse>(
      { error: 'Mesa não encontrada.', code: 'not_found' },
      { status: 404, cors },
    )
  if (ctx.kind !== 'portal' || ctx.channel.kind !== 'table') return missing()
  const table = await tableRow(ctx.db, ctx.channel.id)
  if (!table) return missing()
  return { ...ctx, table, seat: await seatOf(ctx.db, ctx.channel.id, ctx.user.id) }
}

export const forbiddenAtTable = (cors: Record<string, string>, error: string) =>
  jsonResponse<ErrorResponse>({ error, code: 'forbidden' }, { status: 403, cors })
