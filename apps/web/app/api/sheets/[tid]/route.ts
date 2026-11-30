import type { SheetTemplate } from '@share/shared/sheet'
import { templateImportSaveSchema } from '@share/shared/sheet-import'
import { eq, sql } from 'drizzle-orm'
import { sheetTemplates, tableSheets } from '@/db/schema'
import { forbidden, readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { requireTemplate } from '@/lib/sheets/access'
import { toTemplate, type StoredPdfInfo } from '@/lib/sheets/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PUT', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ tid: string }> }

/** JSON with keys sorted: Postgres reorders the keys of a jsonb column. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  )
}

/** A template's working layout, for whoever may edit it. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTemplate(request, (await params).tid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.canEdit) return forbidden(kit.CORS, 'Só quem cuida da ficha pode abri-la no editor.')
  return kit.json<SheetTemplate>(toTemplate(ctx.template))
}

/**
 * Saves the layout (and name, and an imported sheet's review). A changed
 * layout is a new version; players keep the published copy until the Mestre
 * publishes again.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTemplate(request, (await params).tid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.canEdit) return forbidden(kit.CORS, 'Só quem cuida da ficha pode mudá-la.')
  const body = await readBody(request, templateImportSaveSchema, kit.CORS)
  if (body instanceof Response) return body
  const [row] = await ctx.db
    .update(sheetTemplates)
    .set({
      layout: body.layout,
      ...(body.name ? { name: body.name } : {}),
      // An imported sheet's review (what is confirmed, what was ignored).
      ...(body.review && ctx.template.pdf
        ? { pdf: { ...(ctx.template.pdf as StoredPdfInfo), ...body.review } }
        : {}),
      // Only a new page layout is a new version (confirming a field in the review is not).
      ...(canonical(body.layout) !== canonical(ctx.template.layout)
        ? { version: sql`${sheetTemplates.version} + 1` }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(sheetTemplates.id, ctx.template.id))
    .returning()
  const attached = await ctx.db
    .select({ channelId: tableSheets.channelId })
    .from(tableSheets)
    .where(eq(tableSheets.templateId, ctx.template.id))
  for (const { channelId } of attached) {
    void publishPortal(ctx.portal.id, { type: 'sheets', channelId })
  }
  return kit.json<SheetTemplate>(toTemplate(row!))
}
