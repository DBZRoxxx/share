import type { ErrorResponse } from '@share/shared'
import { removeFromRoom } from '@/lib/livekit'
import { requireChannel } from '@/lib/portals/access'
import { canMoveMembers } from '@/lib/portals/permissions'
import { publishVoice } from '@/lib/portals/publish'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; uid: string }> }

/** Disconnects someone from a voice channel (they may come back). Needs Mover membros. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, uid } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canMoveMembers)
  if (ctx instanceof Response) return ctx
  if (!ctx.channel.roomId || !(await removeFromRoom(ctx.channel.roomId, uid))) {
    return kit.json<ErrorResponse>(
      { error: 'Essa pessoa não está mais neste canal.', code: 'not_found' },
      404,
    )
  }
  await publishVoice(ctx)
  return new Response(null, { status: 204, headers: kit.CORS })
}
