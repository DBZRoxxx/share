import { canRunTable, sessionActionSchema, type TableDetail } from '@share/shared/table'
import { eq, sql } from 'drizzle-orm'
import { tables } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Starts a session (the next number, the clock running; a schedule for today
 * or earlier is used up) or ends it. Mestre or mesa admin.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre conduz a sessão.')
  const body = await readBody(request, sessionActionSchema, kit.CORS)
  if (body instanceof Response) return body

  const update =
    body.action === 'start'
      ? ctx.table.sessionStartedAt
        ? {}
        : {
            sessionNumber: sql`${tables.sessionNumber} + 1`,
            sessionStartedAt: new Date(),
            // The session that was scheduled is the one happening now.
            ...(ctx.table.nextSessionAt &&
            ctx.table.nextSessionAt.getTime() < Date.now() + 12 * 3_600_000
              ? { nextSessionAt: null, nextSessionNote: '' }
              : {}),
          }
      : { sessionStartedAt: null }
  const [row] = Object.keys(update).length
    ? await ctx.db
        .update(tables)
        .set(update)
        .where(eq(tables.channelId, ctx.channel.id))
        .returning()
    : [ctx.table]
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, row!, ctx.user.id))
}
