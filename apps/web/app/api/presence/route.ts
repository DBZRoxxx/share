import type { ErrorResponse } from '@share/shared'
import { presenceHeartbeatSchema } from '@share/shared/social'
import { requireUser } from '@/lib/auth/require-user'
import { getRedis } from '@/lib/chat-db'
import { readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { announcePresence } from '@/lib/social/announce'
import { beat } from '@/lib/social/presence'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

/**
 * The app is open (sent every minute and whenever the activity changes).
 * Companheiros and Portal mates hear about it when something changed.
 */
export async function POST(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const body = await readBody(request, presenceHeartbeatSchema, kit.CORS)
  if (body instanceof Response) return body
  const redis = getRedis()
  if (!redis) return kit.json<ErrorResponse>({ error: 'Presença indisponível.' }, 503)
  if (await beat(redis, me.user.id, body.activity)) {
    // Someone invisible changes nothing others can see.
    if (me.user.status !== 'offline') void announcePresence(me.db, me.user.id)
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}
