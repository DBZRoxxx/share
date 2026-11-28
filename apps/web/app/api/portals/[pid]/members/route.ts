import type { MembersResponse } from '@share/shared/portal'
import { requirePortal } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { listMembers } from '@/lib/portals/store'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Members with their profile and role. People waiting for approval only show to admins. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const members = await listMembers(ctx.db, ctx.portal)
  const isAdmin = ctx.membership?.role === 'admin'
  return kit.json<MembersResponse>({
    members: isAdmin ? members : members.filter((m) => !m.pending),
  })
}
