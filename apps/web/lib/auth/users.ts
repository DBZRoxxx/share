import { randomInt } from 'node:crypto'
import { suggestNickname, type AuthProvider, type MeResponse, type Profile } from '@share/shared'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { accounts, users, type UserRow } from '@/db/schema'
import type { ProviderIdentity } from './providers'

export function toProfile(row: UserRow): Profile {
  return {
    id: row.id,
    nickname: row.nickname,
    avatarUrl: row.avatarUrl,
    bio: row.bio,
    status: row.status,
    statusMessage: row.statusMessage,
    onboarded: row.onboarded,
  }
}

/** Postgres unique violation on the nickname index. */
export function isNicknameTaken(error: unknown): boolean {
  const e = error as {
    code?: unknown
    constraint?: unknown
    cause?: { code?: unknown; constraint?: unknown }
  }
  const code = e?.code ?? e?.cause?.code
  const constraint = e?.constraint ?? e?.cause?.constraint
  return code === '23505' && (constraint === undefined || constraint === 'users_nickname_unique')
}

export type SignInResult =
  { ok: true; userId: string; created: boolean } | { ok: false; error: 'account_in_use' }

/**
 * Finds the user behind a Google/Discord account, creating one on first sign-in.
 * With `linkUserId`, attaches the account to that user instead.
 */
export async function signInWithIdentity(
  db: Db,
  identity: ProviderIdentity,
  linkUserId?: string,
): Promise<SignInResult> {
  const [existing] = await db
    .select({ userId: accounts.userId })
    .from(accounts)
    .where(
      and(eq(accounts.provider, identity.provider), eq(accounts.providerAccountId, identity.id)),
    )
    .limit(1)

  if (existing) {
    if (linkUserId && existing.userId !== linkUserId) return { ok: false, error: 'account_in_use' }
    await db
      .update(accounts)
      .set({ email: identity.email, displayName: identity.name })
      .where(
        and(eq(accounts.provider, identity.provider), eq(accounts.providerAccountId, identity.id)),
      )
    return { ok: true, userId: existing.userId, created: false }
  }

  const accountRow = {
    provider: identity.provider,
    providerAccountId: identity.id,
    email: identity.email,
    displayName: identity.name,
  }

  if (linkUserId) {
    // A user has at most one account per provider (accounts_user_provider).
    try {
      await db.insert(accounts).values({ ...accountRow, userId: linkUserId })
    } catch (error) {
      if ((error as { code?: string })?.code === '23505')
        return { ok: false, error: 'account_in_use' }
      throw error
    }
    return { ok: true, userId: linkUserId, created: false }
  }

  // New user. The nickname is only a suggestion (the user confirms it while
  // completing the profile); add a number while it collides with someone else's.
  for (let attempt = 0; attempt < 6; attempt++) {
    const suffix = attempt === 0 ? '' : String(randomInt(10, 10_000))
    const id = crypto.randomUUID()
    try {
      await db.batch([
        db.insert(users).values({
          id,
          nickname: suggestNickname(identity.name, suffix),
          avatarUrl: identity.avatarUrl,
        }),
        db.insert(accounts).values({ ...accountRow, userId: id }),
      ])
      return { ok: true, userId: id, created: true }
    } catch (error) {
      if (!isNicknameTaken(error)) throw error
    }
  }
  throw new Error('could not find a free nickname')
}

export async function getUser(db: Db, userId: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1)
  return row ?? null
}

export async function linkedProviders(db: Db, userId: string): Promise<AuthProvider[]> {
  const rows = await db
    .select({ provider: accounts.provider })
    .from(accounts)
    .where(eq(accounts.userId, userId))
  return rows.map((r) => r.provider).sort()
}

export async function getMe(db: Db, user: UserRow): Promise<MeResponse> {
  return { profile: toProfile(user), providers: await linkedProviders(db, user.id) }
}

/** True when no other user has this nickname (case-insensitive). */
export async function nicknameFree(db: Db, nickname: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.nickname}) = lower(${nickname})`, sql`${users.id} <> ${userId}`))
    .limit(1)
  return !row
}
