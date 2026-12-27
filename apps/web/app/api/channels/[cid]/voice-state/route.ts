import { requireChannel } from '@/lib/portals/access'
import { inRoom } from '@/lib/livekit'
import { canView } from '@/lib/portals/permissions'
import { publishVoice } from '@/lib/portals/publish'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Someone in a voice channel turned their microphone, camera or screen on or
 * off: tell the Portal, so the list under the channel shows it. Best effort.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, {
    dm: true,
    guest: async (channel, userId) => !!channel.roomId && inRoom(channel.roomId, userId),
  })
  if (ctx instanceof Response) return ctx
  await publishVoice(ctx)
  return new Response(null, { status: 204, headers: kit.CORS })
}
