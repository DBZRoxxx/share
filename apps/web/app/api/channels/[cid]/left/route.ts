import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * The app left a voice channel: tell the Portal so lists update right away.
 * Best effort; apps also refresh voice presence on their own.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  if (ctx.channel.kind === 'voice') {
    await publishPortal(ctx.portal.id, { type: 'voice', channelId: ctx.channel.id })
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}
