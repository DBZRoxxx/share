import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { publishVoice } from '@/lib/portals/publish'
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
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, {
    dm: true,
    // Someone moved here for one call may not see the channel anymore: still tell the others.
    guest: async (channel) => !!channel.roomId,
  })
  if (ctx instanceof Response) return ctx
  await publishVoice(ctx)
  return new Response(null, { status: 204, headers: kit.CORS })
}
