import type { ErrorResponse } from '@share/shared'
import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { contentType, dropPreview, previewProblem, savePreview } from '@/lib/portals/stream-preview'
import { getRedis } from '@/lib/chat-db'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The app sends one frame every 20 s while sharing (people behind one IP add up).
const kit = routeKit('PUT, DELETE', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** The caller in a Portal voice channel or mesa they see, and Redis. */
async function context(request: Request, params: Params['params']) {
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal' || !ctx.channel.roomId) {
    return kit.json<ErrorResponse>({ error: 'Só canais de voz têm transmissão.' }, 400)
  }
  const redis = getRedis()
  if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
  return { ctx, redis }
}

/**
 * Body: a small frame (WebP or JPEG) of the caller's screen share in this
 * channel, shown to whoever sees the channel on the caller's profile card.
 * Replaces the last one; kept for a short while only.
 */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const found = await context(request, params)
  if (found instanceof Response) return found
  const type = contentType(request)
  const bytes = await request.arrayBuffer()
  const problem = previewProblem(type, bytes.byteLength)
  if (problem) return kit.json<ErrorResponse>({ error: problem.error }, problem.status)
  await savePreview(found.redis, found.ctx.channel.id, found.ctx.user.id, type, bytes)
  return new Response(null, { status: 204, headers: kit.CORS })
}

/** The caller stopped sharing: their preview goes away now. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const found = await context(request, params)
  if (found instanceof Response) return found
  await dropPreview(found.redis, found.ctx.channel.id, found.ctx.user.id)
  return new Response(null, { status: 204, headers: kit.CORS })
}
