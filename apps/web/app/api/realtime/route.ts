import type { ErrorResponse } from '@share/shared'
import { portalRealtimeChannel, userRealtimeChannel } from '@share/shared/portal'
import { handle } from '@upstash/realtime'
import { and, eq, inArray } from 'drizzle-orm'
import { portalMembers } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { getRealtime } from '@/lib/realtime'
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
      const rows = await me.db
        .select({ portalId: portalMembers.portalId })
        .from(portalMembers)
        .where(
          and(
            eq(portalMembers.userId, me.user.id),
            eq(portalMembers.pending, false),
            inArray(portalMembers.portalId, portalIds),
          ),
        )
      const allowed = new Set(rows.map((r) => r.portalId))
      if (!portalIds.every((id) => allowed.has(id))) return deny()
    },
  })
  return (await handler(request)) ?? new Response(null, { status: 204, headers: kit.CORS })
}

const deny = () =>
  kit.json<ErrorResponse>({ error: 'Você não participa deste Portal.', code: 'forbidden' }, 403)
