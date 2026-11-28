import { deleteSession } from '@/lib/auth/session'
import { requireUser } from '@/lib/auth/require-user'
import { corsHeaders } from '@/lib/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('POST')

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** Ends the session behind the bearer token. */
export async function POST(request: Request) {
  const me = await requireUser(request, CORS)
  if (me instanceof Response)
    return me.status === 401 ? new Response(null, { status: 204, headers: CORS }) : me
  await deleteSession(me.db, me.sessionId)
  return new Response(null, { status: 204, headers: CORS })
}
