import type { ErrorResponse } from '@share/shared'
import {
  canSeatPlayers,
  TABLE_SEATS_MAX,
  tableSeatOrderSchema,
  type TableDetail,
} from '@share/shared/table'
import { and, eq } from 'drizzle-orm'
import { tableMembers } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Puts the Jogadores in a new order in the column of cameras, as the Mestre
 * dragged them: seats 0, 1, 2… top to bottom (past the last seat, none). The
 * order must name every Jogador of the mesa, so a stale one is refused.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canSeatPlayers(ctx.seat)) {
    return forbiddenAtTable(kit.CORS, 'Só o Mestre muda a ordem dos Jogadores.')
  }
  const body = await readBody(request, tableSeatOrderSchema, kit.CORS)
  if (body instanceof Response) return body

  const inMesa = eq(tableMembers.channelId, ctx.channel.id)
  const players = await ctx.db
    .select({ userId: tableMembers.userId })
    .from(tableMembers)
    .where(and(inMesa, eq(tableMembers.tag, 'jogador')))
  const ids = new Set(players.map((p) => p.userId))
  if (ids.size !== body.order.length || body.order.some((id) => !ids.has(id))) {
    return kit.json<ErrorResponse>({ error: 'Os Jogadores da mesa mudaram. Tente de novo.' }, 409)
  }

  // Seats are unique: free them all, then seat everyone in the new order.
  await ctx.db.batch([
    ctx.db.update(tableMembers).set({ seat: null }).where(inMesa),
    ...body.order.slice(0, TABLE_SEATS_MAX).map((userId, seat) =>
      ctx.db
        .update(tableMembers)
        .set({ seat })
        .where(and(inMesa, eq(tableMembers.userId, userId))),
    ),
  ])
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}
