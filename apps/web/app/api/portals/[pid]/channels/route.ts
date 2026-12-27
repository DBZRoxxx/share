import { createRoomId, type ErrorResponse } from '@share/shared'
import {
  canGrant,
  canManageClass,
  canOverrideMember,
  has,
  NO_OVERRIDES,
  P,
  type ChannelOverrides,
} from '@share/shared/permissions'
import { channelCreateSchema, PORTAL_CHANNELS_MAX, type PortalChannel } from '@share/shared/portal'
import { eq } from 'drizzle-orm'
import { channelMemberOverrides, channelOverrides, channels } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { forbidden, readBody, requirePortal, type PortalContext } from '@/lib/portals/access'
import { activeMemberships, channelPermsOf } from '@/lib/portals/classes'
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

/**
 * What a private channel starts with: hidden from @todos, open to the chosen
 * Classes and members and to whoever creates it. The rules for choosing them
 * are those of the overrides routes.
 */
async function privateOverrides(
  ctx: PortalContext,
  body: { kind: string; classIds: string[]; userIds: string[] },
): Promise<ChannelOverrides | Response> {
  const me = ctx.membership!
  const allow = body.kind === 'voice' ? P.VIEW_CHANNELS | P.CONNECT : P.VIEW_CHANNELS
  if (!canGrant(channelPermsOf(ctx.authz, me, NO_OVERRIDES), 0, allow)) {
    return forbidden(kit.CORS, 'Você não pode dar permissões que não tem.')
  }
  const classIds = [...new Set(body.classIds)]
  for (const id of classIds) {
    const cls = ctx.authz.classes.find((c) => c.id === id)
    if (!cls || cls.isDefault || !canManageClass(me, cls)) {
      return forbidden(kit.CORS, 'Você só pode escolher classes abaixo da sua classe mais alta.')
    }
  }
  const userIds = new Set(body.userIds)
  if (userIds.size) {
    const members = await activeMemberships(ctx.db, ctx.portal.id, ctx.portal.ownerId, ctx.authz)
    const byId = new Map(members.map((m) => [m.userId, m]))
    for (const id of userIds) {
      const member = byId.get(id)
      if (!member || !canOverrideMember(me, member)) {
        return forbidden(kit.CORS, 'Você só pode escolher membros abaixo da sua classe mais alta.')
      }
    }
  }
  // Administrators see every channel anyway.
  if (!has(me.permissions, P.ADMINISTRATOR)) userIds.add(me.userId)
  return {
    classes: [
      { classId: ctx.authz.defaultClassId, allow: 0, deny: P.VIEW_CHANNELS },
      ...classIds.map((classId) => ({ classId, allow, deny: 0 })),
    ],
    members: [...userIds].map((userId) => ({ userId, allow, deny: 0 })),
  }
}

/** Adds a text or voice channel at the end, private if asked. Needs Gerenciar canais. */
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

  const overrides = body.private ? await privateOverrides(ctx, body) : NO_OVERRIDES
  if (overrides instanceof Response) return overrides

  let roomId: string | null = null
  if (body.kind === 'voice') {
    const redis = getRedis()
    if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
    roomId = createRoomId()
    await markPortalRooms(redis, ctx.portal.id, [roomId])
  }
  // In one transaction: a private channel is never visible to everyone, not even briefly.
  const channelId = crypto.randomUUID()
  const insert = ctx.db
    .insert(channels)
    .values({
      id: channelId,
      portalId: ctx.portal.id,
      kind: body.kind,
      name: body.name,
      topic: body.topic,
      position: nextPosition(existing),
      roomId,
    })
    .returning()
  const [[row]] = await ctx.db.batch([
    insert,
    ...(overrides.classes.length
      ? [
          ctx.db
            .insert(channelOverrides)
            .values(overrides.classes.map((o) => ({ channelId, ...o }))),
        ]
      : []),
    ...(overrides.members.length
      ? [
          ctx.db
            .insert(channelMemberOverrides)
            .values(overrides.members.map((o) => ({ channelId, portalId: ctx.portal.id, ...o }))),
        ]
      : []),
  ])
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<PortalChannel>(
    toChannel(row!, channelPermsOf(ctx.authz, ctx.membership!, overrides), ctx.authz, overrides),
    201,
  )
}
