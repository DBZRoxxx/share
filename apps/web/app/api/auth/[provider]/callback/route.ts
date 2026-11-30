import { authProviderSchema, type AuthErrorCode, type AuthScheme } from '@share/shared'
import { OAuth2RequestError } from 'arctic'
import { getDb } from '@/db'
import { getRedis } from '@/lib/chat-db'
import { saveLoginCode, takeFlow } from '@/lib/auth/flow-store'
import { fetchIdentity, validateCode } from '@/lib/auth/providers'
import { signInWithIdentity } from '@/lib/auth/users'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ provider: string }> }

function done(
  origin: string,
  app: AuthScheme,
  result: { code: string } | { error: AuthErrorCode },
): Response {
  const url = new URL('/auth/done', origin)
  url.searchParams.set('app', app)
  if ('code' in result) url.searchParams.set('code', result.code)
  else url.searchParams.set('error', result.error)
  return Response.redirect(url, 302)
}

/** Google/Discord send the browser back here after the user signs in. */
export async function GET(request: Request, { params }: Params) {
  const url = new URL(request.url)
  const origin = url.origin
  const provider = authProviderSchema.safeParse((await params).provider)
  const state = url.searchParams.get('state')
  const redis = getRedis()
  const db = getDb()
  if (!provider.success || !state || !/^[\w-]{10,128}$/.test(state)) {
    return new Response('Link de login inválido.', { status: 400 })
  }
  if (!redis || !db) return done(origin, 'share', { error: 'unavailable' })

  const flow = await takeFlow(redis, state).catch(() => null)
  // Without the flow we don't know which app build started it; the installed one is the best guess.
  if (!flow || flow.provider !== provider.data)
    return done(origin, 'share', { error: 'link_expired' })

  if (url.searchParams.get('error')) return done(origin, flow.app, { error: 'cancelled' })
  const code = url.searchParams.get('code')
  if (!code) return done(origin, flow.app, { error: 'provider_failed' })

  try {
    const tokens = await validateCode(flow.provider, origin, code, flow.codeVerifier)
    const identity = await fetchIdentity(flow.provider, tokens)
    const result = await signInWithIdentity(db, identity, flow.linkUserId)
    if (!result.ok) return done(origin, flow.app, { error: result.error })
    const loginCode = await saveLoginCode(redis, {
      userId: result.userId,
      challenge: flow.challenge,
    })
    return done(origin, flow.app, { code: loginCode })
  } catch (error) {
    if (error instanceof OAuth2RequestError) {
      console.warn('oauth code rejected', flow.provider, error.code)
      return done(origin, flow.app, { error: 'provider_failed' })
    }
    console.error('sign-in callback failed', error)
    return done(origin, flow.app, { error: 'unavailable' })
  }
}
