import { canRunTable, tableScheduleSchema, type TableDetail } from '@share/shared/table'
import { eq } from 'drizzle-orm'
import type { ErrorResponse } from '@share/shared'
import { tables } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT, DELETE', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** Schedules the next session (Mestre or mesa admin). Answers to an older date stop counting. */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre marca sessões.')
  const body = await readBody(request, tableScheduleSchema, kit.CORS)
  if (body instanceof Response) return body
  const at = new Date(body.at)
  if (at.getTime() < Date.now() - 60 * 60_000) {
    return kit.json<ErrorResponse>({ error: 'Escolha uma data que ainda não passou.' }, 400)
  }
  const [row] = await ctx.db
    .update(tables)
    .set({ nextSessionAt: at, nextSessionNote: body.note })
    .where(eq(tables.channelId, ctx.channel.id))
    .returning()
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, row!, ctx.user.id))
}

export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre desmarca sessões.')
  const [row] = await ctx.db
    .update(tables)
    .set({ nextSessionAt: null, nextSessionNote: '' })
    .where(eq(tables.channelId, ctx.channel.id))
    .returning()
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, row!, ctx.user.id))
}
