import { authProviderSchema, authStartQuerySchema, type AuthErrorCode } from '@share/shared'
import { generateCodeVerifier, generateState } from 'arctic'
import { getRedis } from '@/lib/chat-db'
import { saveFlow, takeLinkIntent } from '@/lib/auth/flow-store'
import { authorizationUrl, isProviderConfigured } from '@/lib/auth/providers'
import { clientIp } from '@/lib/http'
import { createRateLimiter } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const rateLimit = createRateLimiter({ limit: 20, windowMs: 60_000 })

type Params = { params: Promise<{ provider: string }> }

/** Sends the browser to /auth/done, which reports the result to the app. */
function done(origin: string, app: string, error: AuthErrorCode): Response {
  const url = new URL('/auth/done', origin)
  url.searchParams.set('app', app)
  url.searchParams.set('error', error)
  return Response.redirect(url, 302)
}

/**
 * Opened by the app in the browser: starts the OAuth flow with Google or Discord.
 * `challenge` is the SHA-256 of a verifier only the app knows (see @share/shared auth-link).
 */
export async function GET(request: Request, { params }: Params) {
  const origin = new URL(request.url).origin
  const provider = authProviderSchema.safeParse((await params).provider)
  const query = authStartQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  )
  if (!provider.success || !query.success) {
    return new Response('Link de login inválido.', { status: 400 })
  }
  const { challenge, app, intent } = query.data

  if (!rateLimit(clientIp(request)).ok) return done(origin, app, 'unavailable')
  const redis = getRedis()
  if (!redis || !isProviderConfigured(provider.data)) {
    console.error(
      `sign-in unavailable: redis=${!!redis} provider=${isProviderConfigured(provider.data)}`,
    )
    return done(origin, app, 'unavailable')
  }

  try {
    const linkUserId = intent ? await takeLinkIntent(redis, intent) : undefined
    if (intent && !linkUserId) return done(origin, app, 'link_expired')

    const state = generateState()
    const codeVerifier = generateCodeVerifier()
    await saveFlow(redis, state, {
      provider: provider.data,
      codeVerifier,
      challenge,
      app,
      ...(linkUserId ? { linkUserId } : {}),
    })
    return Response.redirect(authorizationUrl(provider.data, origin, state, codeVerifier), 302)
  } catch (error) {
    console.error('sign-in start failed', error)
    return done(origin, app, 'unavailable')
  }
}
