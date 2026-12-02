import type { MembersResponse } from '@share/shared/portal'
import { requirePortal } from '@/lib/portals/access'
import { canApprove, canView } from '@/lib/portals/permissions'
import { listMembers } from '@/lib/portals/store'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Members with their profile and Classes. People waiting only show to those who approve them. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const members = await listMembers(ctx.db, ctx.portal)
  return kit.json<MembersResponse>({
    members: canApprove(ctx.membership) ? members : members.filter((m) => !m.pending),
  })
}
