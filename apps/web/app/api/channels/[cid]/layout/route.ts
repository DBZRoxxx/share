import type { ErrorResponse } from '@share/shared'
import { EMPTY_LIVE_LAYOUT, liveLayoutSchema, type LiveLayout } from '@share/shared/live-layout'
import { and, eq } from 'drizzle-orm'
import { voiceLayouts } from '@/db/schema'
import { readBody, requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PUT', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** The caller and a voice channel of a Portal they see; Modo Live is only there. */
async function voiceChannel(request: Request, params: Params['params']) {
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal' || ctx.channel.kind !== 'voice') {
    return kit.json<ErrorResponse>({ error: 'O Modo Live é só para canais de voz.' }, 400)
  }
  return ctx
}

/** The caller's Modo Live in this channel (off and empty until they use it). */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await voiceChannel(request, params)
  if (ctx instanceof Response) return ctx
  const [row] = await ctx.db
    .select({ live: voiceLayouts.live, tiles: voiceLayouts.tiles })
    .from(voiceLayouts)
    .where(and(eq(voiceLayouts.userId, ctx.user.id), eq(voiceLayouts.channelId, ctx.channel.id)))
    .limit(1)
  return kit.json<LiveLayout>(row ?? EMPTY_LIVE_LAYOUT)
}

/**
 * Saves the caller's Modo Live in this channel: on or off, and where each tile
 * sits. Only they see it, so nobody else is told.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await voiceChannel(request, params)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, liveLayoutSchema, kit.CORS)
  if (body instanceof Response) return body
  const values = { live: body.live, tiles: body.tiles, updatedAt: new Date() }
  await ctx.db
    .insert(voiceLayouts)
    .values({ userId: ctx.user.id, channelId: ctx.channel.id, ...values })
    .onConflictDoUpdate({ target: [voiceLayouts.userId, voiceLayouts.channelId], set: values })
  return new Response(null, { status: 204, headers: kit.CORS })
}
