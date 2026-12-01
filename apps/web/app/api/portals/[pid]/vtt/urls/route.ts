import type { ErrorResponse } from '@share/shared'
import type { VttUrlsResponse } from '@share/shared/vtt'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { vttAssets } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'
import { signedUrls } from '@/lib/sheets/backgrounds'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 240 })
export const OPTIONS = kit.OPTIONS
/** Long enough for a session; a video map keeps streaming from the same URL. */
const URL_TTL_MS = 12 * 3_600_000
const IDS_MAX = 200

type Params = { params: Promise<{ pid: string }> }

/** Signed URLs of the Portal's maps and tokens (`?ids=a,b,c`), for its members. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const ids = (new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(Boolean)
  if (!ids.length || ids.length > IDS_MAX || !ids.every((id) => z.uuid().safeParse(id).success)) {
    return kit.json<ErrorResponse>({ error: 'Arquivos inválidos.' }, 400)
  }
  const rows = await ctx.db
    .select({ id: vttAssets.id, pathname: vttAssets.pathname })
    .from(vttAssets)
    .where(and(eq(vttAssets.portalId, ctx.portal.id), inArray(vttAssets.id, ids)))
  const { urls, expiresAt } = await signedUrls(
    rows.map((r) => r.pathname),
    URL_TTL_MS,
  )
  return kit.json<VttUrlsResponse>({
    urls: Object.fromEntries(rows.map((r, i) => [r.id, urls[i]!])),
    expiresAt,
  })
}
