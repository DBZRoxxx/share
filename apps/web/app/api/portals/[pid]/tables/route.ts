import { createRoomId, type ErrorResponse } from '@share/shared'
import { tableCreateSchema, type TableDetail } from '@share/shared/table'
import { eq } from 'drizzle-orm'
import { channels, tableMembers, tables } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { readBody, requirePortal } from '@/lib/portals/access'
import { nextPosition } from '@/lib/portals/channels'
import { canCreateTables } from '@/lib/portals/permissions'
import { markPortalRooms } from '@/lib/portals/voice-rooms'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { seedTableSheets } from '@/lib/sheets/store'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 10 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/**
 * Opens a mesa in the Portal. Any member may: whoever creates it is its Mestre
 * and Admin (tags and Admin are per mesa). Each system's ready-made sheet
 * comes attached and published.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canCreateTables)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, tableCreateSchema, kit.CORS)
  if (body instanceof Response) return body

  const redis = getRedis()
  if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
  const existing = await ctx.db
    .select({ position: channels.position })
    .from(channels)
    .where(eq(channels.portalId, ctx.portal.id))
  const channelId = crypto.randomUUID()
  const roomId = createRoomId()
  await markPortalRooms(redis, ctx.portal.id, [roomId])
  await ctx.db.batch([
    ctx.db.insert(channels).values({
      id: channelId,
      portalId: ctx.portal.id,
      kind: 'table',
      name: body.name,
      position: nextPosition(existing),
      roomId,
    }),
    ctx.db.insert(tables).values({ channelId, systems: body.systems }),
    ctx.db
      .insert(tableMembers)
      .values({ channelId, userId: ctx.user.id, tag: 'mestre', admin: true }),
    ...seedTableSheets(ctx.db, ctx.portal.id, channelId, body.systems, ctx.user.id),
  ])
  void publishPortal(ctx.portal.id, { type: 'channels' })
  const [channel] = await ctx.db.select().from(channels).where(eq(channels.id, channelId))
  const [table] = await ctx.db.select().from(tables).where(eq(tables.channelId, channelId))
  return kit.json<TableDetail>(await tableDetail(ctx.db, channel!, table!, ctx.user.id), 201)
}
