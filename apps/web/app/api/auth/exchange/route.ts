import { authExchangeSchema, type ErrorResponse, type SessionResponse } from '@share/shared'
import { getDb } from '@/db'
import { getRedis } from '@/lib/chat-db'
import { takeLoginCode } from '@/lib/auth/flow-store'
import { verifierMatches } from '@/lib/auth/pkce'
import { createSession } from '@/lib/auth/session'
import { getMe, getUser } from '@/lib/auth/users'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('POST')
const rateLimit = createRateLimiter({ limit: 20, windowMs: 60_000 })
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** The app trades the one-time login code (plus its PKCE verifier) for a session. */
export async function POST(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }
  const parsed = authExchangeSchema.safeParse(body)
  if (!parsed.success) return json<ErrorResponse>({ error: 'Requisição inválida' }, 400)

  const redis = getRedis()
  const db = getDb()
  if (!redis || !db)
    return json<ErrorResponse>({ error: 'Servidor indisponível, tente de novo.' }, 503)

  try {
    const login = await takeLoginCode(redis, parsed.data.code)
    if (!login || !verifierMatches(parsed.data.verifier, login.challenge)) {
      return json<ErrorResponse>(
        { error: 'O link de login expirou. Comece de novo.', code: 'invalid_code' },
        400,
      )
    }
    const user = await getUser(db, login.userId)
    if (!user)
      return json<ErrorResponse>({ error: 'Conta não encontrada.', code: 'invalid_code' }, 400)
    const session = await createSession(db, user.id)
    return json<SessionResponse>({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      ...(await getMe(db, user)),
    })
  } catch (error) {
    console.error('session exchange failed', error)
    return json<ErrorResponse>({ error: 'Servidor indisponível, tente de novo.' }, 503)
  }
}
