import type { TableDetail } from '@share/shared/table'
import { routeKit } from '@/lib/route-kit'
import { requireTable } from '@/lib/tables/access'
import { takePlace } from '@/lib/tables/seats'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** Takes a place at the mesa: Portal members come in as Espectador. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.seat) await takePlace(ctx.db, ctx.portal.id, ctx.channel.id, ctx.user.id)
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}
