import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import { getDb, type Db } from '@/db'
import { sessions, users, type UserRow } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import {
  forgetCachedSession,
  forgetCachedUser,
  readCachedSession,
  writeCachedSession,
  type CacheRedis,
} from './session-cache'

/**
 * App sessions: a random token the app keeps and sends as `Authorization: Bearer`.
 * The database only stores its SHA-256, so a leaked table does not leak sessions.
 * Sessions last 90 days and are pushed forward while the app is used.
 *
 * Lookups go through a short Redis cache first (session-cache.ts), so that the
 * app's background requests let the database sleep.
 */

const SESSION_DAYS = 90
const DAY_MS = 86_400_000

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

/** Redis errors never fail a request: the database answers instead. */
async function cached<T>(work: (redis: CacheRedis) => Promise<T>): Promise<T | null> {
  const redis = getRedis()
  if (!redis) return null
  try {
    return await work(redis)
  } catch (error) {
    console.warn('session cache unavailable', error)
    return null
  }
}

export async function createSession(
  db: Db,
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS)
  await db.insert(sessions).values({ id: hashToken(token), userId, expiresAt })
  return { token, expiresAt }
}

export function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/.exec(
    request.headers.get('authorization') ?? '',
  )
  return match?.[1] ?? null
}

export type SessionLookup =
  | { kind: 'none' }
  | { kind: 'invalid' }
  | { kind: 'unavailable' }
  | { kind: 'user'; db: Db; user: UserRow; sessionId: string }

/** The signed-in user behind the request's bearer token. */
export async function sessionFromRequest(request: Request): Promise<SessionLookup> {
  const token = bearerToken(request)
  if (!token) return { kind: 'none' }
  const db = getDb()
  if (!db) return { kind: 'unavailable' }
  const id = hashToken(token)
  const now = new Date()

  const hit = await cached((redis) => readCachedSession(redis, id, now))
  if (hit) {
    if (now.getTime() - hit.session.lastUsedAt.getTime() > DAY_MS) {
      void touchSession(db, id, hit.user, now)
    }
    return { kind: 'user', db, user: hit.user, sessionId: id }
  }

  const [row] = await db
    .select({ user: users, expiresAt: sessions.expiresAt, lastUsedAt: sessions.lastUsedAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, now)))
    .limit(1)
  if (!row) return { kind: 'invalid' }
  if (now.getTime() - row.lastUsedAt.getTime() > DAY_MS) {
    void touchSession(db, id, row.user, now)
  } else {
    void cached((redis) =>
      writeCachedSession(
        redis,
        id,
        { userId: row.user.id, expiresAt: row.expiresAt, lastUsedAt: row.lastUsedAt },
        row.user,
        now,
      ),
    )
  }
  return { kind: 'user', db, user: row.user, sessionId: id }
}

/** Pushes the session's expiry forward (at most once a day) and caches the new dates. */
async function touchSession(db: Db, id: string, user: UserRow, now: Date): Promise<void> {
  const session = {
    userId: user.id,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS),
  }
  // Cached first, so concurrent requests don't all write the same row.
  await cached((redis) => writeCachedSession(redis, id, session, user, now))
  await db
    .update(sessions)
    .set({ lastUsedAt: session.lastUsedAt, expiresAt: session.expiresAt })
    .where(eq(sessions.id, id))
    .catch(() => undefined)
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await cached((redis) => forgetCachedSession(redis, sessionId))
  await db.delete(sessions).where(eq(sessions.id, sessionId))
}

/** Call after changing a users row, so sessions stop serving the old one. */
export async function forgetUser(userId: string): Promise<void> {
  await cached((redis) => forgetCachedUser(redis, userId))
}
