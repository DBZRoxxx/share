import type { ErrorResponse } from '@share/shared'
import { portalRealtimeChannel, userRealtimeChannel } from '@share/shared/portal'
import { handle } from '@upstash/realtime'
import { and, eq } from 'drizzle-orm'
import { portalMembers } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { cachedMemberPortals, rememberMemberPortals } from '@/lib/portals/member-cache'
import { getRealtime } from '@/lib/realtime'
import { REALTIME_FROM_HEADER, withServerStart } from '@/lib/realtime-start'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** The stream asks the app to reconnect a little before this (Upstash Realtime default). */
export const maxDuration = 300

const kit = routeKit('GET', { limit: 60 })
export const OPTIONS = kit.OPTIONS

const PORTAL_PREFIX = portalRealtimeChannel('')
const MAX_CHANNELS = 101

/**
 * Server-sent events for the app: `?channel=user-<me>&channel=portal-<id>…`,
 * plus `last_ack_<channel>=<id>` to replay what was missed. Only the caller's
 * own channel and Portais they are an active member of.
 */
export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const realtime = getRealtime()
  if (!realtime) return kit.json<ErrorResponse>({ error: 'Tempo real indisponível.' }, 503)

  const now = Date.now()
  const handler = handle({
    realtime,
    middleware: async ({ request, channels }) => {
      const me = await requireUser(request, kit.CORS)
      if (me instanceof Response) return me
      if (channels.length > MAX_CHANNELS) {
        return kit.json<ErrorResponse>({ error: 'Canais demais.' }, 400)
      }
      const portalIds: string[] = []
      for (const channel of channels) {
        if (channel === userRealtimeChannel(me.user.id)) continue
        if (!channel.startsWith(PORTAL_PREFIX)) return deny()
        portalIds.push(channel.slice(PORTAL_PREFIX.length))
      }
      if (!portalIds.length) return
      if (portalIds.some((id) => !/^[0-9a-f-]{36}$/.test(id))) return deny()
      // Usually answered from the cache: a Portal not in it may have been joined since.
      const cached = await cachedMemberPortals(me.user.id)
      if (cached && portalIds.every((id) => cached.has(id))) return
      const rows = await me.db
        .select({ portalId: portalMembers.portalId })
        .from(portalMembers)
        .where(and(eq(portalMembers.userId, me.user.id), eq(portalMembers.pending, false)))
      const allowed = rows.map((r) => r.portalId)
      void rememberMemberPortals(me.user.id, allowed)
      if (!portalIds.every((id) => allowed.includes(id))) return deny()
    },
  })
  const response = await handler(new Request(withServerStart(request.url, now), request))
  if (!response) return new Response(null, { status: 204, headers: kit.CORS })
  response.headers.set(REALTIME_FROM_HEADER, String(now))
  response.headers.set('Access-Control-Expose-Headers', REALTIME_FROM_HEADER)
  return response
}

const deny = () =>
  kit.json<ErrorResponse>({ error: 'Você não participa deste Portal.', code: 'forbidden' }, 403)
