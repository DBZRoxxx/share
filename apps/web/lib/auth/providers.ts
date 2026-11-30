import type { AuthProvider } from '@share/shared'
import { decodeIdToken, Discord, Google, type OAuth2Tokens } from 'arctic'

/** Who the provider says signed in. */
export interface ProviderIdentity {
  provider: AuthProvider
  id: string
  name: string | null
  avatarUrl: string | null
  email: string | null
}

const SCOPES: Record<AuthProvider, string[]> = {
  google: ['openid', 'profile', 'email'],
  discord: ['identify', 'email'],
}

/** The callback registered with each provider: `<origin>/api/auth/<provider>/callback`. */
export function redirectUri(provider: AuthProvider, origin: string): string {
  return new URL(`/api/auth/${provider}/callback`, origin).toString()
}

function credentials(provider: AuthProvider): { id: string; secret: string } | null {
  const id = provider === 'google' ? process.env.GOOGLE_CLIENT_ID : process.env.DISCORD_CLIENT_ID
  const secret =
    provider === 'google' ? process.env.GOOGLE_CLIENT_SECRET : process.env.DISCORD_CLIENT_SECRET
  return id && secret ? { id, secret } : null
}

export function isProviderConfigured(provider: AuthProvider): boolean {
  return credentials(provider) !== null
}

function client(provider: AuthProvider, origin: string): Google | Discord {
  const c = credentials(provider)
  if (!c) throw new Error(`${provider} OAuth credentials are missing`)
  const uri = redirectUri(provider, origin)
  return provider === 'google' ? new Google(c.id, c.secret, uri) : new Discord(c.id, c.secret, uri)
}

export function authorizationUrl(
  provider: AuthProvider,
  origin: string,
  state: string,
  codeVerifier: string,
): URL {
  const url = client(provider, origin).createAuthorizationURL(state, codeVerifier, SCOPES[provider])
  // Let people pick which Google/Discord account to use instead of silently reusing one.
  if (provider === 'google') url.searchParams.set('prompt', 'select_account')
  else url.searchParams.set('prompt', 'consent')
  return url
}

export async function validateCode(
  provider: AuthProvider,
  origin: string,
  code: string,
  codeVerifier: string,
): Promise<OAuth2Tokens> {
  return client(provider, origin).validateAuthorizationCode(code, codeVerifier)
}

const httpsOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.startsWith('https://') ? value : null

const stringOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

export async function fetchIdentity(
  provider: AuthProvider,
  tokens: OAuth2Tokens,
): Promise<ProviderIdentity> {
  if (provider === 'google') {
    // The ID token comes straight from Google's token endpoint over TLS, so it
    // can be read without checking its signature.
    const claims = decodeIdToken(tokens.idToken()) as Record<string, unknown>
    const sub = stringOrNull(claims.sub)
    if (!sub) throw new Error('Google ID token has no subject')
    return {
      provider,
      id: sub,
      name: stringOrNull(claims.name) ?? stringOrNull(claims.given_name),
      avatarUrl: httpsOrNull(claims.picture),
      email: claims.email_verified === true ? stringOrNull(claims.email) : null,
    }
  }

  const res = await fetch('https://discord.com/api/v10/users/@me', {
    headers: { Authorization: `Bearer ${tokens.accessToken()}` },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Discord /users/@me failed: ${res.status}`)
  const user = (await res.json()) as Record<string, unknown>
  const id = stringOrNull(user.id)
  if (!id) throw new Error('Discord user has no id')
  const avatar = stringOrNull(user.avatar)
  return {
    provider,
    id,
    name: stringOrNull(user.global_name) ?? stringOrNull(user.username),
    avatarUrl: avatar ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=256` : null,
    email: user.verified === true ? stringOrNull(user.email) : null,
  }
}
