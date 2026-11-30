import type { ErrorResponse } from '@share/shared'
import type { SheetBackgroundsResponse } from '@share/shared/sheet-import'
import { and, eq } from 'drizzle-orm'
import { tableMembers, tableSheets } from '@/db/schema'
import { routeKit } from '@/lib/route-kit'
import { signedUrls } from '@/lib/sheets/backgrounds'
import { requireTemplate } from '@/lib/sheets/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ tid: string }> }

const notFound = () => kit.json<ErrorResponse>({ error: 'Fundo não encontrado.' }, 404)

/**
 * Short-lived URLs of an imported sheet's page images. For whoever edits the
 * template and for the people of a mesa where it is published; anyone else
 * gets a 404, as if there were no background.
 */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTemplate(request, (await params).tid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const paths = ctx.template.backgroundPaths
  if (!paths?.length) return notFound()
  if (!ctx.canEdit) {
    const [seated] = await ctx.db
      .select({ channelId: tableSheets.channelId })
      .from(tableSheets)
      .innerJoin(
        tableMembers,
        and(
          eq(tableMembers.channelId, tableSheets.channelId),
          eq(tableMembers.userId, ctx.user.id),
        ),
      )
      .where(and(eq(tableSheets.templateId, ctx.template.id), eq(tableSheets.state, 'published')))
      .limit(1)
    if (!seated) return notFound()
  }
  return kit.json<SheetBackgroundsResponse>(await signedUrls(paths))
}
