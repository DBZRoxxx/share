import type { ErrorResponse } from '@share/shared'
import { requireChannel } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** Rings the other person of a Sussurro: "Fulano está te chamando". */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, () => false, { dm: true })
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'dm') {
    return kit.json<ErrorResponse>({ error: 'Só dá para chamar num Sussurro.' }, 400)
  }
  await publishUser(ctx.other, {
    type: 'ring',
    channelId: ctx.channel.id,
    from: { id: ctx.user.id, nickname: ctx.user.nickname, avatarUrl: ctx.user.avatarUrl },
  })
  return new Response(null, { status: 204, headers: kit.CORS })
}
