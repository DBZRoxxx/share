import { requireUser } from '@/lib/auth/require-user'
import { getRedis } from '@/lib/chat-db'
import { routeKit } from '@/lib/route-kit'
import { announcePresence } from '@/lib/social/announce'
import { leave } from '@/lib/social/presence'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

/** The app is closing: show the person offline now instead of when the heartbeat runs out. */
export async function POST(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const redis = getRedis()
  if (redis && (await leave(redis, me.user.id)) && me.user.status !== 'offline') {
    await announcePresence(me.db, me.user.id)
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}
