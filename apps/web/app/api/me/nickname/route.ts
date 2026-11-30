import { nicknameSchema } from '@share/shared'
import { requireUser } from '@/lib/auth/require-user'
import { nicknameFree } from '@/lib/auth/users'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('GET')
const rateLimit = createRateLimiter({ limit: 120, windowMs: 60_000 })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** `?value=` → whether the signed-in user can take this nickname. */
export async function GET(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me

  const parsed = nicknameSchema.safeParse(new URL(request.url).searchParams.get('value') ?? '')
  if (!parsed.success) {
    return jsonResponse(
      { available: false, error: parsed.error.issues[0]?.message ?? 'Nickname inválido' },
      { cors: CORS },
    )
  }
  const available = await nicknameFree(me.db, parsed.data, me.user.id)
  return jsonResponse(
    { available, ...(available ? {} : { error: 'Esse nickname já está em uso.' }) },
    { cors: CORS },
  )
}
