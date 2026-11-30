import type { ErrorResponse } from '@share/shared'
import { ringEndSchema } from '@share/shared/social'
import { readBody, requireChannel } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 40 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** Ends a ring: declined or answered by the callee, cancelled or missed by the caller. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, () => false, { dm: true })
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'dm') {
    return kit.json<ErrorResponse>({ error: 'Só dá para chamar num Sussurro.' }, 400)
  }
  const body = await readBody(request, ringEndSchema, kit.CORS)
  if (body instanceof Response) return body
  await publishUser(ctx.other, { type: 'ring-end', channelId: ctx.channel.id, reason: body.reason })
  return new Response(null, { status: 204, headers: kit.CORS })
}
