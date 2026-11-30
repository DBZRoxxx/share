import { tableSheetAddSchema, type TableSheetsResponse } from '@share/shared/sheet'
import { BUILTIN_SHEETS, blankSheet, isBuiltinSystem } from '@share/shared/sheets'
import { canRunTable } from '@share/shared/table'
import type { ErrorResponse } from '@share/shared'
import { sheetTemplates, tableSheets } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { tableSheetList } from '@/lib/sheets/store'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS
const SHEETS_PER_TABLE = 20

type Params = { params: Promise<{ cid: string }> }

/** The mesa's sheets: published ones for players, every one for the Mestre and mesa admins. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  return kit.json<TableSheetsResponse>({
    sheets: await tableSheetList(ctx.db, ctx.channel.id, canRunTable(ctx.seat)),
  })
}

/**
 * Adds a sheet to the mesa as a draft: a copy of a ready-made one (stored in
 * the Portal, so other mesas can use it too), or a blank page for `custom`.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre adiciona fichas.')
  const body = await readBody(request, tableSheetAddSchema, kit.CORS)
  if (body instanceof Response) return body
  const builtin = isBuiltinSystem(body.system) ? BUILTIN_SHEETS[body.system] : null
  if (!builtin && body.system !== 'custom') {
    return kit.json<ErrorResponse>({ error: 'Sistema desconhecido.' }, 400)
  }
  const current = await tableSheetList(ctx.db, ctx.channel.id, true)
  if (current.length >= SHEETS_PER_TABLE) {
    return kit.json<ErrorResponse>({ error: `Uma mesa tem até ${SHEETS_PER_TABLE} fichas.` }, 409)
  }
  const id = crypto.randomUUID()
  await ctx.db.batch([
    ctx.db.insert(sheetTemplates).values({
      id,
      portalId: ctx.portal.id,
      system: body.system,
      name: builtin?.name ?? 'Ficha nova',
      layout: builtin ? builtin.build() : blankSheet(),
      origin: builtin ? 'builtin' : 'blank',
      createdBy: ctx.user.id,
    }),
    ctx.db.insert(tableSheets).values({ channelId: ctx.channel.id, templateId: id }),
  ])
  void publishPortal(ctx.portal.id, { type: 'sheets', channelId: ctx.channel.id })
  return kit.json<TableSheetsResponse>(
    { sheets: await tableSheetList(ctx.db, ctx.channel.id, true) },
    201,
  )
}
