import { authProviderSchema, type ErrorResponse, type MeResponse } from '@share/shared'
import { and, eq } from 'drizzle-orm'
import { accounts } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { getMe, linkedProviders } from '@/lib/auth/users'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('DELETE')
const rateLimit = createRateLimiter({ limit: 10, windowMs: 60_000 })
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

type Params = { params: Promise<{ provider: string }> }

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** Unlinks Google or Discord. The last linked provider can't go: it is the only way in. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me
  const provider = authProviderSchema.safeParse((await params).provider)
  if (!provider.success) return json<ErrorResponse>({ error: 'Provedor inválido' }, 400)

  const providers = await linkedProviders(me.db, me.user.id)
  if (!providers.includes(provider.data)) return json<MeResponse>(await getMe(me.db, me.user))
  if (providers.length <= 1) {
    return json<ErrorResponse>(
      {
        error: 'Mantenha pelo menos uma conta conectada para conseguir entrar.',
        code: 'last_account',
      },
      409,
    )
  }
  await me.db
    .delete(accounts)
    .where(and(eq(accounts.userId, me.user.id), eq(accounts.provider, provider.data)))
  return json<MeResponse>(await getMe(me.db, me.user))
}
