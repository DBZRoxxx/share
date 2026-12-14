import { sql } from 'drizzle-orm'
import { z } from 'zod'
import { channelReads } from '@/db/schema'
import { readBody, requireChannel } from '@/lib/portals/access'
import { dropAllMentions, dropReadMentions } from '@/lib/portals/mentions'
import { canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

const bodySchema = z.object({ seq: z.number().int().min(0) })

/**
 * Remembers the newest message seen in a text channel (never moves back); for
 * a voice channel, that its call's chat was read.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, bodySchema, kit.CORS)
  if (body instanceof Response) return body
  // A voice channel's chat is the call's (its seqs start over when the room is
  // forgotten): reading it clears all its mentions, and keeps no read seq.
  if (ctx.channel.kind === 'voice') {
    await dropAllMentions(ctx.db, ctx.user.id, ctx.channel.id)
    return new Response(null, { status: 204, headers: kit.CORS })
  }
  const seq = Math.min(body.seq, ctx.channel.lastSeq)
  await ctx.db
    .insert(channelReads)
    .values({ userId: ctx.user.id, channelId: ctx.channel.id, lastSeq: seq })
    .onConflictDoUpdate({
      target: [channelReads.userId, channelReads.channelId],
      set: { lastSeq: sql`greatest(${channelReads.lastSeq}, excluded.last_seq)` },
    })
  if (ctx.channel.portalId) await dropReadMentions(ctx.db, ctx.user.id, ctx.channel.id, seq)
  return new Response(null, { status: 204, headers: kit.CORS })
}
