import type { ErrorResponse, MeResponse } from '@share/shared'
import { put } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { users } from '@/db/schema'
import { AVATAR_MAX_BYTES, AVATAR_TYPES } from '@/lib/auth/avatar'
import { requireUser } from '@/lib/auth/require-user'
import { getMe } from '@/lib/auth/users'
import { corsHeaders, jsonResponse, rateLimited } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = corsHeaders('POST')
const rateLimit = createRateLimiter({ limit: 10, windowMs: 60_000 })
const json = <T>(body: T, status = 200) => jsonResponse(body, { status, cors: CORS })

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

/**
 * Body: the already-cropped photo (WebP/PNG/JPEG, up to 1 MB). Stored in the
 * public avatars Blob store under avatars/<user id>/ and set on the profile.
 */
export async function POST(request: Request) {
  const limited = rateLimited(request, rateLimit, CORS)
  if (limited) return limited
  const me = await requireUser(request, CORS)
  if (me instanceof Response) return me

  // The avatars store is linked to the project with the AVATARS_BLOB prefix and
  // authenticates with the deployment's Vercel OIDC token (found by @vercel/blob
  // on Vercel; in local dev it comes from `vercel env pull`) plus its store id.
  // A read-write token also works as a fallback.
  const storeId = process.env.AVATARS_BLOB_STORE_ID
  const token = process.env.AVATARS_BLOB_READ_WRITE_TOKEN
  const auth = storeId ? { storeId } : token ? { token } : null
  if (!auth) return json<ErrorResponse>({ error: 'Envio de fotos indisponível.' }, 503)

  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(AVATAR_TYPES as readonly string[]).includes(type)) {
    return json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > AVATAR_MAX_BYTES) {
    return json<ErrorResponse>({ error: 'A foto precisa ter até 1 MB.' }, 413)
  }

  try {
    const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
    const blob = await put(`avatars/${me.user.id}/avatar.${ext}`, Buffer.from(bytes), {
      access: 'public',
      ...auth,
      contentType: type,
      addRandomSuffix: true,
      cacheControlMaxAge: 31_536_000,
    })
    const [row] = await me.db
      .update(users)
      .set({ avatarUrl: blob.url, updatedAt: new Date() })
      .where(eq(users.id, me.user.id))
      .returning()
    return json<MeResponse>(await getMe(me.db, row ?? me.user))
  } catch (error) {
    console.error('avatar upload failed', error)
    return json<ErrorResponse>({ error: 'Não deu para salvar a foto. Tente de novo.' }, 503)
  }
}
