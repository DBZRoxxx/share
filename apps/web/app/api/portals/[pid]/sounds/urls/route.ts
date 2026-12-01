import type { ErrorResponse } from '@share/shared'
import { SOUNDS_PER_PORTAL, type SoundUrlsResponse } from '@share/shared/soundboard'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { portalSounds } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'
import { signedUrls } from '@/lib/sheets/backgrounds'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS
/** Long enough for a session; the app keeps the files once downloaded. */
const URL_TTL_MS = 12 * 3_600_000

type Params = { params: Promise<{ pid: string }> }

/** Signed URLs of the Portal's sounds (`?ids=a,b,c`), for its members. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const ids = (new URL(request.url).searchParams.get('ids') ?? '').split(',').filter(Boolean)
  if (
    !ids.length ||
    ids.length > SOUNDS_PER_PORTAL ||
    !ids.every((id) => z.uuid().safeParse(id).success)
  ) {
    return kit.json<ErrorResponse>({ error: 'Sons inválidos.' }, 400)
  }
  const rows = await ctx.db
    .select({ id: portalSounds.id, pathname: portalSounds.pathname })
    .from(portalSounds)
    .where(and(eq(portalSounds.portalId, ctx.portal.id), inArray(portalSounds.id, ids)))
  const { urls, expiresAt } = await signedUrls(
    rows.map((r) => r.pathname),
    URL_TTL_MS,
  )
  return kit.json<SoundUrlsResponse>({
    urls: Object.fromEntries(rows.map((r, i) => [r.id, urls[i]!])),
    expiresAt,
  })
}
