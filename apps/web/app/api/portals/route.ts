import { createRoomId, type ErrorResponse } from '@share/shared'
import { portalCreateSchema, type PortalResponse, type PortalsResponse } from '@share/shared/portal'
import { channels, portalMembers, portals } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { getRedis } from '@/lib/chat-db'
import { readBody } from '@/lib/portals/access'
import { templateChannels } from '@/lib/portals/channels'
import { listPortals, portalSummary } from '@/lib/portals/store'
import { voiceByChannel } from '@/lib/portals/voice'
import { markPortalRooms } from '@/lib/portals/voice-rooms'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
const createKit = routeKit('POST', { limit: 10 })
export const OPTIONS = kit.OPTIONS

/** The caller's Portais, with channels, read positions and who is in each voice channel. */
export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const list = await listPortals(me.db, me.user.id)
  const voice = await voiceByChannel(list.portals.flatMap((p) => p.channels))
  return kit.json<PortalsResponse>({ ...list, voice })
}

/** Creates a Portal from a template; the creator is its owner and an admin. */
export async function POST(request: Request) {
  const limited = createKit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const body = await readBody(request, portalCreateSchema, kit.CORS)
  if (body instanceof Response) return body

  const portalId = crypto.randomUUID()
  const starting = templateChannels(body.template, () => createRoomId())
  // Voice rooms are marked before they exist in the database, so the old token
  // route can never hand one out as a free-for-all room.
  const redis = getRedis()
  if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
  await markPortalRooms(
    redis,
    portalId,
    starting.flatMap((c) => (c.roomId ? [c.roomId] : [])),
  )

  await me.db.batch([
    me.db.insert(portals).values({
      id: portalId,
      name: body.name,
      description: body.description,
      iconHue: body.iconHue,
      joinMode: body.joinMode,
      ownerId: me.user.id,
    }),
    me.db.insert(portalMembers).values({ portalId, userId: me.user.id, role: 'admin' }),
    me.db.insert(channels).values(starting.map((c) => ({ ...c, portalId }))),
  ])
  const summary = await portalSummary(
    me.db,
    {
      id: portalId,
      name: body.name,
      description: body.description,
      iconUrl: null,
      iconHue: body.iconHue,
      joinMode: body.joinMode,
      invitePolicy: 'admins',
      ownerId: me.user.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    { userId: me.user.id, role: 'admin', pending: false, owner: true },
  )
  return kit.json<PortalResponse>({ portal: summary }, 201)
}
