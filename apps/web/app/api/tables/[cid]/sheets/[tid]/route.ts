import type { ErrorResponse } from '@share/shared'
import { tableSheetStateSchema, type TableSheetsResponse } from '@share/shared/sheet'
import { canRunTable } from '@share/shared/table'
import { and, eq } from 'drizzle-orm'
import { sheetTemplates, tableMembers, tableSheets } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { tableSheetList } from '@/lib/sheets/store'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; tid: string }> }

/**
 * Publishes a sheet to the mesa's players (a copy of the template as it is now)
 * or takes it back. Players are told when it is published.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, tid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre publica fichas.')
  const body = await readBody(request, tableSheetStateSchema, kit.CORS)
  if (body instanceof Response) return body
  const [row] = await ctx.db
    .select({ template: sheetTemplates })
    .from(tableSheets)
    .innerJoin(sheetTemplates, eq(sheetTemplates.id, tableSheets.templateId))
    .where(and(eq(tableSheets.channelId, ctx.channel.id), eq(tableSheets.templateId, tid)))
    .limit(1)
  if (!row)
    return kit.json<ErrorResponse>({ error: 'Ficha não encontrada.', code: 'not_found' }, 404)

  const where = and(eq(tableSheets.channelId, ctx.channel.id), eq(tableSheets.templateId, tid))
  if (body.state === 'published') {
    await ctx.db
      .update(tableSheets)
      .set({
        state: 'published',
        publishedLayout: row.template.layout,
        publishedVersion: row.template.version,
      })
      .where(where)
    const players = await ctx.db
      .select({ userId: tableMembers.userId })
      .from(tableMembers)
      .where(and(eq(tableMembers.channelId, ctx.channel.id), eq(tableMembers.tag, 'jogador')))
    for (const p of players) {
      void publishUser(p.userId, {
        type: 'sheet-published',
        channelId: ctx.channel.id,
        templateId: tid,
        name: row.template.name,
        tableName: ctx.channel.name,
      })
    }
  } else {
    await ctx.db.update(tableSheets).set({ state: 'unpublished' }).where(where)
  }
  void publishPortal(ctx.portal.id, { type: 'sheets', channelId: ctx.channel.id })
  return kit.json<TableSheetsResponse>({
    sheets: await tableSheetList(ctx.db, ctx.channel.id, true),
  })
}
