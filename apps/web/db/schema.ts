import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'

/**
 * Accounts. Sign-in is only through Google or Discord: a user has one or two
 * provider accounts and no password. Limits mirror packages/shared/src/profile.ts;
 * the server validates the format, the database keeps the hard limits.
 */

export const profileStatus = pgEnum('profile_status', ['online', 'ocupado', 'offline'])
export const authProvider = pgEnum('auth_provider', ['google', 'discord'])

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    nickname: text('nickname').notNull(),
    avatarUrl: text('avatar_url'),
    bio: text('bio').notNull().default(''),
    status: profileStatus('status').notNull().default('online'),
    statusMessage: text('status_message').notNull().default(''),
    /** False until the user finishes the "complete seu perfil" step. */
    onboarded: boolean('onboarded').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_nickname_unique').on(sql`lower(${t.nickname})`),
    check('users_nickname_length', sql`char_length(${t.nickname}) between 1 and 45`),
    check('users_bio_length', sql`char_length(${t.bio}) <= 190`),
    check('users_status_message_length', sql`char_length(${t.statusMessage}) <= 80`),
    check('users_avatar_https', sql`${t.avatarUrl} is null or ${t.avatarUrl} like 'https://%'`),
  ],
)

/** A Google or Discord account linked to a user. */
export const accounts = pgTable(
  'accounts',
  {
    provider: authProvider('provider').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email'),
    displayName: text('display_name'),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.providerAccountId] }),
    uniqueIndex('accounts_user_provider').on(t.userId, t.provider),
  ],
)

/** App sessions. `id` is the SHA-256 of the token; the token itself is never stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user').on(t.userId)],
)

export type UserRow = typeof users.$inferSelect
