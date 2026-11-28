import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt } from 'drizzle-orm'
import { getDb, type Db } from '@/db'
import { sessions, users, type UserRow } from '@/db/schema'

/**
 * App sessions: a random token the app keeps and sends as `Authorization: Bearer`.
 * The database only stores its SHA-256, so a leaked table does not leak sessions.
 * Sessions last 90 days and are pushed forward while the app is used.
 */

const SESSION_DAYS = 90
const DAY_MS = 86_400_000

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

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
  const [row] = await db
    .select({ user: users, lastUsedAt: sessions.lastUsedAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, now)))
    .limit(1)
  if (!row) return { kind: 'invalid' }
  if (now.getTime() - row.lastUsedAt.getTime() > DAY_MS) {
    void db
      .update(sessions)
      .set({ lastUsedAt: now, expiresAt: new Date(now.getTime() + SESSION_DAYS * DAY_MS) })
      .where(eq(sessions.id, id))
      .catch(() => undefined)
  }
  return { kind: 'user', db, user: row.user, sessionId: id }
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId))
}
