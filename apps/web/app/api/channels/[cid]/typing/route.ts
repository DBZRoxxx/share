import { has, P } from '@share/shared/permissions'
import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { publishTyping } from '@/lib/portals/typing'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Clients send one signal every few seconds while typing.
const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * The caller is typing in a text channel, a mesa or a Sussurro: whoever sees
 * it is told (best effort, nothing is stored). Needs Enviar mensagens.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  const mayWrite =
    ctx.channel.kind !== 'voice' && (ctx.kind === 'dm' || has(ctx.perms, P.SEND_MESSAGES))
  if (mayWrite) {
    await publishTyping(ctx).catch((error: unknown) => console.warn('typing publish failed', error))
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}
