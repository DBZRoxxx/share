import type { BansResponse } from '@share/shared/portal'
import { desc, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { portalBans, users } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { canManageBans } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Who is banned from the Portal, newest first. Needs Banir membros. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canManageBans)
  if (ctx instanceof Response) return ctx
  const banner = alias(users, 'banner')
  const rows = await ctx.db
    .select({
      userId: users.id,
      nickname: users.nickname,
      avatarUrl: users.avatarUrl,
      bannedBy: banner.nickname,
      createdAt: portalBans.createdAt,
    })
    .from(portalBans)
    .innerJoin(users, eq(users.id, portalBans.userId))
    .leftJoin(banner, eq(banner.id, portalBans.bannedBy))
    .where(eq(portalBans.portalId, ctx.portal.id))
    .orderBy(desc(portalBans.createdAt))
  return kit.json<BansResponse>({
    bans: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  })
}
