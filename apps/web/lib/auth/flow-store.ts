import { randomBytes } from 'node:crypto'
import type { AuthProvider, AuthScheme } from '@share/shared'
import type { Redis } from '@upstash/redis'

/**
 * Short-lived sign-in state, kept in Redis (Upstash) and read once:
 *
 *   auth:flow:{state}   one OAuth round trip with Google/Discord     10 min
 *   auth:code:{code}    login code waiting for the app's verifier     2 min
 *   auth:link:{intent}  "attach a provider to this user" ticket       10 min
 */

export interface AuthFlow {
  provider: AuthProvider
  codeVerifier: string
  /** SHA-256 of the app's verifier, checked again at /api/auth/exchange. */
  challenge: string
  app: AuthScheme
  linkUserId?: string
}

export interface LoginCode {
  userId: string
  challenge: string
}

const FLOW_TTL_S = 600
const CODE_TTL_S = 120
const LINK_TTL_S = 600

export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url')

async function take<T>(redis: Redis, key: string): Promise<T | null> {
  const raw = await redis.getdel<string>(key)
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function saveFlow(redis: Redis, state: string, flow: AuthFlow): Promise<void> {
  await redis.set(`auth:flow:${state}`, JSON.stringify(flow), { ex: FLOW_TTL_S })
}

export const takeFlow = (redis: Redis, state: string) => take<AuthFlow>(redis, `auth:flow:${state}`)

export async function saveLoginCode(redis: Redis, value: LoginCode): Promise<string> {
  const code = randomToken()
  await redis.set(`auth:code:${code}`, JSON.stringify(value), { ex: CODE_TTL_S })
  return code
}

export const takeLoginCode = (redis: Redis, code: string) =>
  take<LoginCode>(redis, `auth:code:${code}`)

export async function saveLinkIntent(redis: Redis, userId: string): Promise<string> {
  const intent = randomToken()
  await redis.set(`auth:link:${intent}`, JSON.stringify({ userId }), { ex: LINK_TTL_S })
  return intent
}

export async function takeLinkIntent(redis: Redis, intent: string): Promise<string | null> {
  const value = await take<{ userId?: unknown }>(redis, `auth:link:${intent}`)
  return typeof value?.userId === 'string' ? value.userId : null
}
