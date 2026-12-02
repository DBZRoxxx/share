import { canAdminTable, tableUpdateSchema, type TableDetail } from '@share/shared/table'
import { eq } from 'drizzle-orm'
import { channels, tables } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { canManageChannels } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PATCH, DELETE', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}

/** Name and systems (mesa admins); the Mestre's plate (also the Mestre). */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, tableUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  const mestreOnly = Object.keys(body).every((k) => k === 'mestreLabel')
  // Mestres may rename their plate; everything else is for the mesa's Admins.
  const allowed = canAdminTable(ctx.seat) || (mestreOnly && ctx.seat?.tag === 'mestre')
  if (!allowed) return forbiddenAtTable(kit.CORS, 'Só os admins da mesa podem mudar isso.')

  if (body.name) {
    await ctx.db.update(channels).set({ name: body.name }).where(eq(channels.id, ctx.channel.id))
  }
  const tableUpdate = {
    ...(body.systems && { systems: body.systems }),
    ...(body.mestreLabel !== undefined && { mestreLabel: body.mestreLabel }),
  }
  if (Object.keys(tableUpdate).length) {
    await ctx.db.update(tables).set(tableUpdate).where(eq(tables.channelId, ctx.channel.id))
  }
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  if (body.name) void publishPortal(ctx.portal.id, { type: 'channels' })
  const [channel] = await ctx.db.select().from(channels).where(eq(channels.id, ctx.channel.id))
  const [table] = await ctx.db.select().from(tables).where(eq(tables.channelId, ctx.channel.id))
  return kit.json<TableDetail>(await tableDetail(ctx.db, channel!, table!, ctx.user.id))
}

/** Closes the mesa for good (its chat, rolls and notes). Mesa admins, or Gerenciar canais. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canAdminTable(ctx.seat) && !canManageChannels(ctx.membership)) {
    return forbiddenAtTable(kit.CORS, 'Só os admins podem apagar a mesa.')
  }
  await ctx.db.delete(channels).where(eq(channels.id, ctx.channel.id))
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
