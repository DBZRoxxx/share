import type { ErrorResponse } from '@share/shared'
import type { OverridesResponse } from '@share/shared/permissions'
import { requireChannel } from '@/lib/portals/access'
import { canManageChannels } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** A channel's permission overrides, per Class and per member. Needs Gerenciar canais. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') {
    return kit.json<ErrorResponse>({ error: 'Canal não encontrado.', code: 'not_found' }, 404)
  }
  return kit.json<OverridesResponse>({
    overrides: ctx.overrides.classes,
    members: ctx.overrides.members,
  })
}
