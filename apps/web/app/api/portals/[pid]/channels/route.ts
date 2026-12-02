import { createRoomId, type ErrorResponse } from '@share/shared'
import { channelCreateSchema, PORTAL_CHANNELS_MAX, type PortalChannel } from '@share/shared/portal'
import { eq } from 'drizzle-orm'
import { channels } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { readBody, requirePortal } from '@/lib/portals/access'
import { channelPermsOf } from '@/lib/portals/classes'
import { nextPosition, toChannel } from '@/lib/portals/channels'
import { canManageChannels } from '@/lib/portals/permissions'
import { markPortalRooms } from '@/lib/portals/voice-rooms'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Adds a text or voice channel at the end. Needs Gerenciar canais. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, channelCreateSchema, kit.CORS)
  if (body instanceof Response) return body

  const existing = await ctx.db
    .select({ kind: channels.kind, position: channels.position })
    .from(channels)
    .where(eq(channels.portalId, ctx.portal.id))
  if (existing.filter((c) => c.kind === body.kind).length >= PORTAL_CHANNELS_MAX) {
    return kit.json<ErrorResponse>(
      {
        error: `Um Portal tem no máximo ${PORTAL_CHANNELS_MAX} canais de cada tipo.`,
        code: 'too_many_channels',
      },
      409,
    )
  }

  let roomId: string | null = null
  if (body.kind === 'voice') {
    const redis = getRedis()
    if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
    roomId = createRoomId()
    await markPortalRooms(redis, ctx.portal.id, [roomId])
  }
  const [row] = await ctx.db
    .insert(channels)
    .values({
      portalId: ctx.portal.id,
      kind: body.kind,
      name: body.name,
      topic: body.topic,
      position: nextPosition(existing),
      roomId,
    })
    .returning()
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<PortalChannel>(
    toChannel(row!, channelPermsOf(ctx.authz, ctx.membership!, [])),
    201,
  )
}
