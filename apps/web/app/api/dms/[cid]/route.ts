import type { ErrorResponse } from '@share/shared'
import { dmRespondSchema } from '@share/shared/social'
import { z } from 'zod'
import { requireUser } from '@/lib/auth/require-user'
import { readBody } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { setDmState } from '@/lib/social/dms'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Answers a message request: `accepted` moves the Sussurro to the caller's
 * Mensagens diretas, `ignored` hides it. Only the caller's side changes; the
 * other person isn't told.
 */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const cid = (await params).cid
  const missing = () =>
    kit.json<ErrorResponse>({ error: 'Sussurro não encontrado.', code: 'not_found' }, 404)
  if (!z.string().uuid().safeParse(cid).success) return missing()
  const body = await readBody(request, dmRespondSchema, kit.CORS)
  if (body instanceof Response) return body
  if (!(await setDmState(me.db, me.user.id, cid, body.state))) return missing()
  await publishUser(me.user.id, { type: 'dms' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
