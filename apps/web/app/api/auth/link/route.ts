import type { ErrorResponse } from '@share/shared'
import { getRedis } from '@/lib/chat-db'
import { saveLinkIntent } from '@/lib/auth/flow-store'
import { requireUser } from '@/lib/auth/require-user'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('POST')
const rateLimit = createRateLimiter({ limit: 10, windowMs: 60_000 })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/**
 * Ticket to link a second provider to the signed-in account. The app passes it
 * as `intent` to /api/auth/<provider>/start, since the browser has no session.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me
  const redis = getRedis()
  if (!redis) {
    return jsonResponse<ErrorResponse>(
      { error: 'Servidor indisponível, tente de novo.' },
      { status: 503, cors: CORS },
    )
  }
  const intent = await saveLinkIntent(redis, me.user.id)
  return jsonResponse({ intent }, { cors: CORS })
}
