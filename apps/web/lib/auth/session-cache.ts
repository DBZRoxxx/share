import type { UserRow } from '@/db/schema'

/**
 * Sessions and their users kept in Redis for a few minutes, so that what the
 * app sends in the background (presence every couple of minutes, the realtime stream
 * reconnecting) does not query Postgres. Neon suspends the database only after
 * some minutes without queries: without this it never sleeps while an app is open.
 *
 * Two keys, so that a profile change drops one key whatever the sessions:
 *   sess:{<token hash>} → { userId, expiresAt, lastUsedAt }
 *   user:{<id>}         → the users row
 */

export const SESSION_CACHE_TTL_S = 600

/** What this needs of the Upstash client (strings in and out). */
export interface CacheRedis {
  get(key: string): Promise<string | null>
  mget(...keys: string[]): Promise<(string | null)[]>
  set(key: string, value: string, opts: { ex: number }): Promise<unknown>
  del(...keys: string[]): Promise<number>
}

export interface CachedSession {
  userId: string
  expiresAt: Date
  lastUsedAt: Date
}

const sessionKey = (id: string) => `sess:{${id}}`
const userKey = (id: string) => `user:{${id}}`

/**
 * Whose session each one is, as far as this server instance knows. That never
 * changes, so knowing it lets both keys be read in one command (Upstash bills
 * per command). Whether the session is still valid always comes from Redis.
 */
const owners = new Map<string, string>()
const OWNERS_MAX = 5000

function rememberOwner(sessionId: string, userId: string) {
  if (owners.size >= OWNERS_MAX && !owners.has(sessionId)) owners.clear()
  owners.set(sessionId, userId)
}

function parse(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const toDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The cached session and its user, or null when either is missing, unreadable or expired. */
export async function readCachedSession(
  redis: CacheRedis,
  sessionId: string,
  now: Date,
): Promise<{ session: CachedSession; user: UserRow } | null> {
  const owner = owners.get(sessionId)
  const [rawSession = null, rawUser = null] = owner
    ? await redis.mget(sessionKey(sessionId), userKey(owner))
    : [await redis.get(sessionKey(sessionId))]
  const s = parse(rawSession)
  if (!s || typeof s.userId !== 'string') return null
  const expiresAt = toDate(s.expiresAt)
  const lastUsedAt = toDate(s.lastUsedAt)
  if (!expiresAt || !lastUsedAt || expiresAt <= now) return null

  const u = parse(owner === s.userId ? rawUser : await redis.get(userKey(s.userId)))
  if (!u || u.id !== s.userId) return null
  rememberOwner(sessionId, s.userId)
  const createdAt = toDate(u.createdAt)
  const updatedAt = toDate(u.updatedAt)
  if (!createdAt || !updatedAt) return null
  return {
    session: { userId: s.userId, expiresAt, lastUsedAt },
    user: { ...(u as unknown as UserRow), createdAt, updatedAt },
  }
}

/** Keeps the session (never past its expiry) and, when given, its user. */
export async function writeCachedSession(
  redis: CacheRedis,
  sessionId: string,
  session: CachedSession,
  user: UserRow | null,
  now: Date,
): Promise<void> {
  const left = Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000)
  const ex = Math.min(SESSION_CACHE_TTL_S, left)
  if (ex <= 0) return
  await Promise.all([
    redis.set(sessionKey(sessionId), JSON.stringify(session), { ex }),
    user && redis.set(userKey(user.id), JSON.stringify(user), { ex: SESSION_CACHE_TTL_S }),
  ])
}

export async function forgetCachedSession(redis: CacheRedis, sessionId: string): Promise<void> {
  await redis.del(sessionKey(sessionId))
}

/** After the users row changed: the next request reads it again. */
export async function forgetCachedUser(redis: CacheRedis, userId: string): Promise<void> {
  await redis.del(userKey(userId))
}
