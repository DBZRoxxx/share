import type { ErrorResponse } from '@share/shared'
import { isInviteCode, type InvitePreview } from '@share/shared/portal'
import { requireUser } from '@/lib/auth/require-user'
import { invitePreview } from '@/lib/portals/invite-preview'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ code: string }> }

/** The Portal behind an invite, for the "Entrar no Portal" screen. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const code = (await params).code
  const preview = isInviteCode(code) ? await invitePreview(me.db, code, me.user.id) : null
  if (!preview) {
    return kit.json<ErrorResponse>(
      { error: 'Esse convite não existe. Confira o link.', code: 'invite_invalid' },
      404,
    )
  }
  return kit.json<InvitePreview>(preview)
}
