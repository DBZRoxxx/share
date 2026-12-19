import { z } from 'zod'

/**
 * Sign-in hand-off between the browser and the desktop app.
 *
 * Accounts come only from Google or Discord; the app has no passwords.
 *
 *  1. The app makes a random verifier and opens
 *     `<web>/api/auth/<provider>/start?challenge=<sha256(verifier)>&app=<scheme>`.
 *  2. The server runs the OAuth flow with the provider and creates or finds the
 *     account, then sends the browser to `/auth/done`, which hands a one-time
 *     login code to the app as `share://auth/callback?code=…`.
 *  3. The app posts the code and its verifier to `/api/auth/exchange` and gets a
 *     session token. A code caught by another program is useless without the
 *     verifier, which never leaves the app.
 *
 * Dev builds use their own scheme so they never steal links from an installed app.
 */

export const AUTH_PROVIDERS = ['google', 'discord'] as const
export const authProviderSchema = z.enum(AUTH_PROVIDERS)
export type AuthProvider = z.infer<typeof authProviderSchema>

export const AUTH_SCHEMES = ['share', 'share-dev'] as const
export type AuthScheme = (typeof AUTH_SCHEMES)[number]
export const DEV_PROTOCOL: AuthScheme = 'share-dev'

export function isAuthScheme(value: unknown): value is AuthScheme {
  return typeof value === 'string' && (AUTH_SCHEMES as readonly string[]).includes(value)
}

/** base64url without padding, 43 chars for a SHA-256 digest. */
const challengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const verifierSchema = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/)
const opaqueSchema = z.string().regex(/^[A-Za-z0-9_-]{20,128}$/)

export const authStartQuerySchema = z.object({
  challenge: challengeSchema,
  app: z.enum(AUTH_SCHEMES),
  /** From /api/auth/link: attach this provider to the signed-in account. */
  intent: opaqueSchema.optional(),
})

export const authExchangeSchema = z.object({
  code: opaqueSchema,
  verifier: verifierSchema,
})

/** Where the app opens the browser to sign in or link a provider. */
export function authStartUrl(
  webUrl: string,
  provider: AuthProvider,
  params: { challenge: string; app: AuthScheme; intent?: string },
): string {
  const url = new URL(`/api/auth/${provider}/start`, webUrl)
  url.searchParams.set('challenge', params.challenge)
  url.searchParams.set('app', params.app)
  if (params.intent) url.searchParams.set('intent', params.intent)
  return url.toString()
}

export type AuthLinkResult = { code: string } | { error: string }

/** Deep link the web page opens to give the result back to the app. */
export function authDeepLink(scheme: AuthScheme, result: AuthLinkResult): string {
  const params = new URLSearchParams(
    'code' in result ? { code: result.code } : { error: result.error },
  )
  return `${scheme}://auth/callback?${params.toString()}`
}

/** Reads a `share://auth/callback` link; null for any other link. */
export function parseAuthLink(input: string): AuthLinkResult | null {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return null
  }
  const scheme = url.protocol.replace(/:$/, '')
  if (!isAuthScheme(scheme)) return null
  // share://auth/callback parses with host "auth" and path "/callback".
  if (url.host !== 'auth' || url.pathname !== '/callback') return null
  const code = url.searchParams.get('code')
  if (code && opaqueSchema.safeParse(code).success) return { code }
  const error = url.searchParams.get('error')
  return { error: error ? error.slice(0, 200) : 'unknown' }
}

/** Error codes the sign-in flow reports back to the app. */
export type AuthErrorCode =
  'cancelled' | 'provider_failed' | 'account_in_use' | 'link_expired' | 'unavailable'

export const AUTH_ERROR_MESSAGES: Record<AuthErrorCode, string> = {
  cancelled: 'O login foi cancelado.',
  provider_failed: 'Não deu para confirmar sua conta com o provedor. Tente de novo.',
  account_in_use: 'Essa conta já está ligada a outro perfil do Tavernly.',
  link_expired: 'O link de login expirou. Comece de novo.',
  unavailable: 'O servidor está indisponível. Tente de novo em instantes.',
}
