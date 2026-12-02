import { createRoomId, type ErrorResponse } from '@share/shared'
import { DEFAULT_EVERYONE, EVERYONE_NAME, P } from '@share/shared/permissions'
import { portalCreateSchema, type PortalResponse, type PortalsResponse } from '@share/shared/portal'
import { channels, portalClasses, portalMemberClasses, portalMembers, portals } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { getRedis } from '@/lib/chat-db'
import { readBody } from '@/lib/portals/access'
import { templateChannels } from '@/lib/portals/channels'
import { listPortals, loadPortal, portalSummary } from '@/lib/portals/store'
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

/**
 * Creates a Portal from a template; the creator is its owner. It starts with
 * @todos and an Admin Class (held by the creator) to build on.
 */
export async function POST(request: Request) {
  const limited = createKit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const body = await readBody(request, portalCreateSchema, kit.CORS)
  if (body instanceof Response) return body

  const portalId = crypto.randomUUID()
  const adminClassId = crypto.randomUUID()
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
    me.db.insert(portalMembers).values({ portalId, userId: me.user.id }),
    me.db.insert(portalClasses).values([
      { id: portalId, portalId, name: EVERYONE_NAME, permissions: DEFAULT_EVERYONE },
      {
        id: adminClassId,
        portalId,
        name: 'Admin',
        color: '#e0a43a',
        position: 0,
        permissions: P.ADMINISTRATOR,
        hoist: true,
      },
    ]),
    me.db
      .insert(portalMemberClasses)
      .values({ portalId, userId: me.user.id, classId: adminClassId }),
    me.db.insert(channels).values(starting.map((c) => ({ ...c, portalId }))),
  ])
  const found = await loadPortal(me.db, portalId, me.user.id)
  const summary = await portalSummary(me.db, found!.portal, found!.membership!, found!.authz)
  return kit.json<PortalResponse>({ portal: summary }, 201)
}
