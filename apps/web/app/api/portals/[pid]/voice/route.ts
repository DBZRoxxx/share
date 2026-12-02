import type { VoiceResponse } from '@share/shared/portal'
import { eq } from 'drizzle-orm'
import { channels } from '@/db/schema'
import { requirePortal } from '@/lib/portals/access'
import { visibleChannelIds } from '@/lib/portals/classes'
import { canView } from '@/lib/portals/permissions'
import { voiceByChannel } from '@/lib/portals/voice'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Who is in each voice channel of the Portal the caller sees, right now. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const voice = await ctx.db
    .select({ id: channels.id, roomId: channels.roomId })
    .from(channels)
    .where(eq(channels.portalId, ctx.portal.id))
  const visible = await visibleChannelIds(
    ctx.db,
    ctx.authz,
    ctx.membership!,
    voice.map((c) => c.id),
  )
  return kit.json<VoiceResponse>({
    channels: await voiceByChannel(voice.filter((c) => visible.has(c.id))),
  })
}
