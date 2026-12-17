import type { ErrorResponse } from '@share/shared'
import type { StreamPreviewResponse } from '@share/shared/portal'
import { z } from 'zod'
import { getRedis } from '@/lib/chat-db'
import { requireChannel } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { loadPreview } from '@/lib/portals/stream-preview'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; uid: string }> }

/**
 * The last frame of someone's screen share in this channel, for whoever sees
 * the channel (others get a 404, as for the channel itself). 404 when they are
 * not sharing, or their app has not sent a frame yet.
 */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, uid } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const missing = () => kit.json<ErrorResponse>({ error: 'Sem prévia.', code: 'not_found' }, 404)
  if (ctx.kind !== 'portal' || !z.string().uuid().safeParse(uid).success) return missing()
  const redis = getRedis()
  if (!redis) return kit.json<ErrorResponse>({ error: 'Servidor indisponível.' }, 503)
  const preview = await loadPreview(redis, ctx.channel.id, uid)
  if (!preview) return missing()
  const res = kit.json<StreamPreviewResponse>(preview)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
