import { profileUpdateSchema, type ErrorResponse, type MeResponse } from '@share/shared'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { users } from '@/db/schema'
import { isAllowedAvatarUrl } from '@/lib/auth/avatar'
import { requireUser } from '@/lib/auth/require-user'
import { getMe, isNicknameTaken } from '@/lib/auth/users'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('GET, PATCH')
const rateLimit = createRateLimiter({ limit: 60, windowMs: 60_000 })
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

const patchSchema = profileUpdateSchema.extend({
  /** Sent once, when the user finishes "complete seu perfil". */
  onboarded: z.literal(true).optional(),
})

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/** The signed-in account: profile and linked providers. */
export async function GET(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me
  return json<MeResponse>(await getMe(me.db, me.user))
}

/** Edits the signed-in user's own profile. */
export async function PATCH(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }
  const parsed = patchSchema.safeParse(body)
  if (!parsed.success) {
    return json<ErrorResponse>({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos' }, 400)
  }
  const update = parsed.data
  if (update.avatarUrl && !isAllowedAvatarUrl(update.avatarUrl)) {
    return json<ErrorResponse>({ error: 'Foto não permitida' }, 400)
  }

  const values = {
    ...(update.nickname !== undefined && { nickname: update.nickname }),
    ...(update.bio !== undefined && { bio: update.bio }),
    ...(update.status !== undefined && { status: update.status }),
    ...(update.statusMessage !== undefined && { statusMessage: update.statusMessage }),
    ...(update.avatarUrl !== undefined && { avatarUrl: update.avatarUrl }),
    ...(update.onboarded && { onboarded: true }),
  }
  if (!Object.keys(values).length) return json<MeResponse>(await getMe(me.db, me.user))

  try {
    const [row] = await me.db
      .update(users)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(users.id, me.user.id))
      .returning()
    return json<MeResponse>(await getMe(me.db, row ?? me.user))
  } catch (error) {
    if (isNicknameTaken(error)) {
      return json<ErrorResponse>(
        { error: 'Esse nickname já está em uso.', code: 'nickname_taken' },
        409,
      )
    }
    console.error('profile update failed', error)
    return json<ErrorResponse>({ error: 'Servidor indisponível, tente de novo.' }, 503)
  }
}
