import { EMPTY_LIVE_LAYOUT, liveLayoutSchema, type LiveLayout } from '@share/shared/live-layout'
import { and, eq } from 'drizzle-orm'
import { voiceLayouts } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { requireVoiceChannel } from '@/lib/portals/live-layout'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PUT', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** The caller's Modo Live in this channel (off and empty until they use it). */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireVoiceChannel(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const [row] = await ctx.db
    .select({
      live: voiceLayouts.live,
      tiles: voiceLayouts.tiles,
      borders: voiceLayouts.borders,
      background: voiceLayouts.background,
    })
    .from(voiceLayouts)
    .where(and(eq(voiceLayouts.userId, ctx.user.id), eq(voiceLayouts.channelId, ctx.channel.id)))
    .limit(1)
  return kit.json<LiveLayout>(row ?? EMPTY_LIVE_LAYOUT)
}

/**
 * Saves the caller's Modo Live in this channel: on or off, where each tile
 * sits and its border color. The wallpaper has its own route (./background).
 * Only they see it, so nobody else is told.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireVoiceChannel(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, liveLayoutSchema, kit.CORS)
  if (body instanceof Response) return body
  const values = {
    live: body.live,
    tiles: body.tiles,
    ...(body.borders && { borders: body.borders }),
    updatedAt: new Date(),
  }
  await ctx.db
    .insert(voiceLayouts)
    .values({ userId: ctx.user.id, channelId: ctx.channel.id, ...values })
    .onConflictDoUpdate({ target: [voiceLayouts.userId, voiceLayouts.channelId], set: values })
  return new Response(null, { status: 204, headers: kit.CORS })
}
