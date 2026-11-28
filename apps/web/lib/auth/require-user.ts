import type { ErrorResponse } from '@share/shared'
import { jsonResponse } from '@/lib/http'
import { sessionFromRequest, type SessionLookup } from './session'

type SignedIn = Extract<SessionLookup, { kind: 'user' }>

/** The signed-in user, or the error response to send back. */
export async function requireUser(
  request: Request,
  cors: Record<string, string>,
): Promise<SignedIn | Response> {
  let lookup: SessionLookup
  try {
    lookup = await sessionFromRequest(request)
  } catch (error) {
    console.error('session lookup failed', error)
    lookup = { kind: 'unavailable' }
  }
  if (lookup.kind === 'user') return lookup
  if (lookup.kind === 'unavailable') {
    return jsonResponse<ErrorResponse>(
      { error: 'Servidor indisponível, tente de novo.' },
      { status: 503, cors },
    )
  }
  return jsonResponse<ErrorResponse>(
    { error: 'Sua sessão expirou. Entre de novo.', code: 'unauthorized' },
    { status: 401, cors },
  )
}
