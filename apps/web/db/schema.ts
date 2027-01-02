import type { LiveTile } from '@share/shared/live-layout'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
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

/**
 * Portais: a group's place with text and voice channels. Limits mirror
 * packages/shared/src/portal.ts.
 */

export const joinMode = pgEnum('portal_join_mode', ['invite', 'approval'])
/** `dm`: a Sussurro between two people (no Portal), see dm_threads. */
export const channelKind = pgEnum('channel_kind', ['text', 'voice', 'dm', 'table'])

export const portals = pgTable(
  'portals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    iconUrl: text('icon_url'),
    iconHue: integer('icon_hue').notNull().default(30),
    joinMode: joinMode('join_mode').notNull().default('invite'),
    /** Has every permission; cannot be removed. */
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('portals_name_length', sql`char_length(${t.name}) between 1 and 50`),
    check('portals_description_length', sql`char_length(${t.description}) <= 190`),
    check('portals_icon_hue', sql`${t.iconHue} between 0 and 359`),
    check('portals_icon_https', sql`${t.iconUrl} is null or ${t.iconUrl} like 'https://%'`),
  ],
)

export const portalMembers = pgTable(
  'portal_members',
  {
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Asked to join a Portal with approval; not a member yet. */
    pending: boolean('pending').notNull().default(false),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.portalId, t.userId] }),
    index('portal_members_user').on(t.userId),
  ],
)

export const channels = pgTable(
  'channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null for a Sussurro (kind dm). */
    portalId: uuid('portal_id').references(() => portals.id, { onDelete: 'cascade' }),
    kind: channelKind('kind').notNull(),
    name: text('name').notNull(),
    topic: text('topic').notNull().default(''),
    position: integer('position').notNull().default(0),
    /**
     * LiveKit room of a voice channel or of a Sussurro's calls (a room id, so the
     * room chat and music work as is).
     */
    roomId: text('room_id'),
    /** Seq of the newest event of a text channel; bumped to number new events. */
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index('channels_portal').on(t.portalId, t.position),
    uniqueIndex('channels_room').on(t.roomId),
    check('channels_name_length', sql`char_length(${t.name}) between 1 and 40`),
    check('channels_topic_length', sql`char_length(${t.topic}) <= 120`),
    check(
      'channels_room_kind',
      sql`(${t.kind}::text in ('voice', 'dm', 'table')) = (${t.roomId} is not null)`,
    ),
    check('channels_dm_portal', sql`(${t.portalId} is null) = (${t.kind}::text = 'dm')`),
  ],
)

/**
 * Append-only event log of a text channel, folded by clients with
 * `applyChatEvent` (same format as the room chat). Kept for good.
 */
export const channelEvents = pgTable(
  'channel_events',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    eventId: text('event_id').notNull(),
    authorId: uuid('author_id').references(() => users.id, { onDelete: 'set null' }),
    /** The JSON envelope without its seq. */
    envelope: text('envelope').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.seq] }),
    uniqueIndex('channel_events_event').on(t.channelId, t.eventId),
  ],
)

/** Per-channel metadata for validating events (see lib/chat-plan.ts metaKey). */
export const channelMeta = pgTable(
  'channel_meta',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: text('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.key] })],
)

/** The newest seq each person has seen in a text channel. */
export const channelReads = pgTable(
  'channel_reads',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    lastSeq: bigint('last_seq', { mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId] })],
)

/**
 * Someone's Modo Live in a voice channel: whether it is on, where they pinned
 * each tile of the call, each tile's border color and the wallpaper (a public
 * Blob URL, under live-backgrounds/<channel>/<user>/). See
 * packages/shared/src/live-layout.ts. Only that person sees it.
 */
export const voiceLayouts = pgTable(
  'voice_layouts',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    live: boolean('live').notNull().default(false),
    tiles: jsonb('tiles').$type<LiveTile[]>().notNull().default([]),
    borders: jsonb('borders').$type<Record<string, string>>().notNull().default({}),
    background: text('background'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId] })],
)

/**
 * Who a message in a Portal channel mentions (`@nickname`, or everyone for
 * `@here`), so each person sees their unread mentions: the ones past their
 * channel_reads seq.
 */
export const channelMentions = pgTable(
  'channel_mentions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    seq: bigint('seq', { mode: 'number' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channelId, t.seq] })],
)

export const portalInvites = pgTable(
  'portal_invites',
  {
    code: text('code').primaryKey(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    maxUses: integer('max_uses'),
    uses: integer('uses').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('portal_invites_portal').on(t.portalId)],
)

/**
 * Classes: a Portal's roles (packages/shared/src/permissions.ts). The row whose
 * id is the Portal's id is @todos, which everyone has. `position` 0 is the top.
 */
export const portalClasses = pgTable(
  'portal_classes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color'),
    position: integer('position').notNull().default(0),
    permissions: integer('permissions').notNull().default(0),
    hoist: boolean('hoist').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('portal_classes_portal').on(t.portalId, t.position),
    uniqueIndex('portal_classes_id_portal').on(t.id, t.portalId),
    check('portal_classes_name_length', sql`char_length(${t.name}) between 1 and 32`),
    check('portal_classes_color', sql`${t.color} is null or ${t.color} ~ '^#[0-9a-f]{6}$'`),
    check('portal_classes_permissions', sql`${t.permissions} >= 0`),
  ],
)

export const portalMemberClasses = pgTable(
  'portal_member_classes',
  {
    portalId: uuid('portal_id').notNull(),
    userId: uuid('user_id').notNull(),
    classId: uuid('class_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.portalId, t.userId, t.classId] }),
    index('portal_member_classes_class').on(t.classId),
    foreignKey({
      name: 'portal_member_classes_member_fk',
      columns: [t.portalId, t.userId],
      foreignColumns: [portalMembers.portalId, portalMembers.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'portal_member_classes_class_fk',
      columns: [t.classId, t.portalId],
      foreignColumns: [portalClasses.id, portalClasses.portalId],
    }).onDelete('cascade'),
  ],
)

/** A channel's permission overrides for one Class (bits it allows and denies there). */
export const channelOverrides = pgTable(
  'channel_overrides',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    classId: uuid('class_id')
      .notNull()
      .references(() => portalClasses.id, { onDelete: 'cascade' }),
    allow: integer('allow').notNull().default(0),
    deny: integer('deny').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.classId] }),
    index('channel_overrides_class').on(t.classId),
    check('channel_overrides_disjoint', sql`(${t.allow} & ${t.deny}) = 0`),
  ],
)

/** A channel's permission overrides for one member; gone when they leave the Portal. */
export const channelMemberOverrides = pgTable(
  'channel_member_overrides',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').notNull(),
    userId: uuid('user_id').notNull(),
    allow: integer('allow').notNull().default(0),
    deny: integer('deny').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.userId] }),
    index('channel_member_overrides_member').on(t.portalId, t.userId),
    foreignKey({
      name: 'channel_member_overrides_member_fk',
      columns: [t.portalId, t.userId],
      foreignColumns: [portalMembers.portalId, portalMembers.userId],
    }).onDelete('cascade'),
    check('channel_member_overrides_disjoint', sql`(${t.allow} & ${t.deny}) = 0`),
  ],
)

/** People who cannot join a Portal again, whatever the invite. */
export const portalBans = pgTable(
  'portal_bans',
  {
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bannedBy: uuid('banned_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.portalId, t.userId] })],
)

export type PortalClassRow = typeof portalClasses.$inferSelect
export type PortalRow = typeof portals.$inferSelect
export type ChannelRow = typeof channels.$inferSelect
export type InviteRow = typeof portalInvites.$inferSelect

/**
 * Amigos and Sussurros. Pairs are stored once with the two user ids in
 * order (user_low < user_high), so a pair can't exist twice.
 */

export const friendshipStatus = pgEnum('friendship_status', ['pending', 'accepted'])

export const friendships = pgTable(
  'friendships',
  {
    userLow: uuid('user_low')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHigh: uuid('user_high')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Who asked; the other one accepts. */
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: friendshipStatus('status').notNull().default('pending'),
    createdAt: createdAt(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userLow, t.userHigh] }),
    index('friendships_high').on(t.userHigh),
    check('friendships_order', sql`${t.userLow} < ${t.userHigh}`),
  ],
)

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('blocks_blocked').on(t.blockedId),
  ],
)

/**
 * Where each person stands with a Sussurro: `accepted` (in their Mensagens
 * diretas), `request` (someone who isn't their amigo wrote first: it waits
 * in Solicitações) or `ignored` (they refused it: hidden).
 */
export const dmState = pgEnum('dm_state', ['accepted', 'request', 'ignored'])

/** The two people of a Sussurro (a channel of kind dm). One per pair. */
export const dmThreads = pgTable(
  'dm_threads',
  {
    channelId: uuid('channel_id')
      .primaryKey()
      .references(() => channels.id, { onDelete: 'cascade' }),
    userLow: uuid('user_low')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHigh: uuid('user_high')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** user_low's side of the Sussurro (see dmState). */
    lowState: dmState('low_state').notNull().default('accepted'),
    /** user_high's side of the Sussurro (see dmState). */
    highState: dmState('high_state').notNull().default('accepted'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('dm_threads_pair').on(t.userLow, t.userHigh),
    index('dm_threads_high').on(t.userHigh),
    check('dm_threads_order', sql`${t.userLow} < ${t.userHigh}`),
  ],
)

export type FriendshipRow = typeof friendships.$inferSelect

/**
 * Mesas: a channel of kind `table` in a Portal, with its own members and tags
 * (valid only at that mesa), a scene, and sessions.
 */

export const tableTag = pgEnum('table_tag', ['mestre', 'jogador', 'espectador'])
export const rsvpAnswer = pgEnum('rsvp_answer', ['yes', 'no'])

export const tables = pgTable(
  'tables',
  {
    channelId: uuid('channel_id')
      .primaryKey()
      .references(() => channels.id, { onDelete: 'cascade' }),
    /** System ids (shared/src/table.ts); the first is the main one. */
    systems: text('systems').array().notNull(),
    // No longer used (the old scene image, the session timer and Foundry). Kept
    // until the app that reads them is gone from production, then dropped.
    sceneUrl: text('scene_url'),
    sceneCaption: text('scene_caption').notNull().default(''),
    sessionNumber: integer('session_number').notNull().default(0),
    sessionStartedAt: timestamp('session_started_at', { withTimezone: true }),
    foundryUrl: text('foundry_url'),
    nextSessionAt: timestamp('next_session_at', { withTimezone: true }),
    nextSessionNote: text('next_session_note').notNull().default(''),
    /** The plate under the Mestre's portrait at the mesa. */
    mestreLabel: text('mestre_label').notNull().default('Mestre'),
  },
  (t) => [
    check('tables_mestre_label', sql`char_length(${t.mestreLabel}) between 1 and 24`),
    check('tables_systems', sql`cardinality(${t.systems}) between 1 and 10`),
  ],
)

export const tableMembers = pgTable(
  'table_members',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tag: tableTag('tag').notNull().default('espectador'),
    admin: boolean('admin').notNull().default(false),
    /**
     * A Jogador's place around the mesa (0, 1, 2…), kept across sessions and
     * reconnections so cameras never move; null for the Mestre and Espectadores.
     */
    seat: integer('seat'),
    /**
     * Their character in play: on their portrait and in the chat. Null: none
     * chosen (a Jogador's oldest, the Mestre as themselves; see
     * lib/sheets/in-play.ts).
     */
    characterId: uuid('character_id').references((): AnyPgColumn => characters.id, {
      onDelete: 'set null',
    }),
    /** The color of their 3D dice, `#rrggbb`; null: the usual one. */
    diceColor: text('dice_color'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.channelId, t.userId] }),
    index('table_members_user').on(t.userId),
    uniqueIndex('table_members_seat')
      .on(t.channelId, t.seat)
      .where(sql`${t.seat} is not null`),
    check(
      'table_members_dice_color',
      sql`${t.diceColor} is null or ${t.diceColor} ~ '^#[0-9a-f]{6}$'`,
    ),
    check('table_members_seat_range', sql`${t.seat} is null or ${t.seat} between 0 and 19`),
    /** One Mestre per mesa at a time. */
    uniqueIndex('table_members_one_mestre')
      .on(t.channelId)
      .where(sql`${t.tag} = 'mestre'`),
  ],
)

/** "Vou" / "Não vou" for the session scheduled at `session_at`. */
export const tableRsvps = pgTable(
  'table_rsvps',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    answer: rsvpAnswer('answer').notNull(),
    sessionAt: timestamp('session_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.userId] })],
)

/** The items the Mestre keeps to hand out (packages/shared/src/items.ts): inventories hold copies. */
export const tableItems = pgTable(
  'table_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    note: text('note').notNull().default(''),
    imageUrl: text('image_url'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('table_items_channel').on(t.channelId),
    check('table_items_name', sql`char_length(${t.name}) between 1 and 100`),
    check('table_items_note', sql`char_length(${t.note}) <= 1000`),
    check('table_items_image_https', sql`${t.imageUrl} is null or ${t.imageUrl} like 'https://%'`),
  ],
)

/** Notes passed at the mesa (the Mestre's whispers and the answers). */
export const tableNotes = pgTable(
  'table_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toIds: uuid('to_ids').array().notNull(),
    text: text('text').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('table_notes_channel').on(t.channelId, t.createdAt),
    check('table_notes_length', sql`char_length(${t.text}) between 1 and 500`),
  ],
)

export type TableRow = typeof tables.$inferSelect

/**
 * Fichas. A template (the sheet's layout) belongs to a Portal so it can be used
 * at any of its mesas; a mesa attaches templates and publishes them to its
 * players. A character is one person's filled sheet at one mesa, seen only by
 * its owner and that mesa's Mestre. Layouts and data are validated by
 * packages/shared/src/sheet.ts.
 */

export const sheetState = pgEnum('sheet_state', ['draft', 'published', 'unpublished'])
export const characterStatus = pgEnum('character_status', [
  'draft',
  'pending',
  'approved',
  'returned',
])

export const sheetTemplates = pgTable(
  'sheet_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    /** A system id from shared/src/table.ts, or `custom`. */
    system: text('system').notNull(),
    name: text('name').notNull(),
    layout: jsonb('layout').notNull(),
    /** Goes up by one each time the layout is saved. */
    version: integer('version').notNull().default(1),
    /** `builtin` (a ready-made sheet), `blank` (built from scratch) or `pdf` (imported). */
    origin: text('origin').notNull().default('builtin'),
    /**
     * Imported from a PDF: the file name, the review of each field, the
     * formulas found and who declared they may use the file (SheetPdfInfo).
     */
    pdf: jsonb('pdf'),
    /** The page images behind the fields, in the private Blob store (pathnames). */
    backgroundPaths: jsonb('background_paths').$type<string[]>(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('sheet_templates_portal').on(t.portalId),
    check('sheet_templates_name', sql`char_length(${t.name}) between 1 and 60`),
    check('sheet_templates_origin', sql`${t.origin} in ('builtin', 'blank', 'pdf')`),
  ],
)

export const tableSheets = pgTable(
  'table_sheets',
  {
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => sheetTemplates.id, { onDelete: 'cascade' }),
    state: sheetState('state').notNull().default('draft'),
    /**
     * What players get: a copy of the template's layout and version taken when
     * the Mestre publishes, so edits stay a draft until the next publish.
     * Null until first published.
     */
    publishedVersion: integer('published_version'),
    publishedLayout: jsonb('published_layout'),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.templateId] })],
)

export const characters = pgTable(
  'characters',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id')
      .notNull()
      .references(() => sheetTemplates.id, { onDelete: 'cascade' }),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    portraitUrl: text('portrait_url'),
    /** Values by field key; keys no longer in the template are kept. */
    data: jsonb('data').notNull().default({}),
    status: characterStatus('status').notNull().default('draft'),
    reviewNote: text('review_note').notNull().default(''),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('characters_channel_owner').on(t.channelId, t.ownerId),
    index('characters_owner').on(t.ownerId),
    check('characters_name', sql`char_length(${t.name}) between 1 and 60`),
    check(
      'characters_portrait_https',
      sql`${t.portraitUrl} is null or ${t.portraitUrl} like 'https://%'`,
    ),
    check('characters_review_note', sql`char_length(${t.reviewNote}) <= 500`),
  ],
)

export type SheetTemplateRow = typeof sheetTemplates.$inferSelect
export type CharacterRow = typeof characters.$inferSelect

// ── VTT (Fase 8) ─────────────────────────────────────────────────────────────

/** Maps and tokens of a Portal, in the private Blob store; any mesa of the Portal uses them. */
export const vttAssets = pgTable(
  'vtt_assets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    /** `map` (image or video) or `token`. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    pathname: text('pathname').notNull(),
    contentType: text('content_type').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('vtt_assets_portal').on(t.portalId, t.kind),
    check('vtt_assets_kind', sql`${t.kind} in ('map', 'token')`),
    check('vtt_assets_name', sql`char_length(${t.name}) between 1 and 80`),
  ],
)

/** The scenes of a mesa: a map with its grid, and the items placed on it. */
export const vttScenes = pgTable(
  'vtt_scenes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => channels.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    mapAssetId: uuid('map_asset_id').references(() => vttAssets.id, { onDelete: 'set null' }),
    /** The map's size in pixels (the scene's coordinate space). */
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    grid: jsonb('grid').notNull(),
    settings: jsonb('settings').notNull(),
    /** The scene everyone at the mesa sees (one per mesa). */
    active: boolean('active').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    /** Goes up by one with each change to its items; clients fetch what is newer. */
    seq: bigint('seq', { mode: 'number' }).notNull().default(0),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('vtt_scenes_channel').on(t.channelId),
    uniqueIndex('vtt_scenes_one_active')
      .on(t.channelId)
      .where(sql`${t.active}`),
    check('vtt_scenes_name', sql`char_length(${t.name}) between 1 and 60`),
  ],
)

/**
 * What is on a scene: tokens, drawings, areas, walls and lights. Ids come
 * from the app (it shows an item before the server has it); deleted items
 * stay as tombstones so every client learns of the deletion.
 */
export const vttItems = pgTable(
  'vtt_items',
  {
    id: uuid('id').primaryKey(),
    sceneId: uuid('scene_id')
      .notNull()
      .references(() => vttScenes.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    data: jsonb('data').notNull(),
    /** Only the Mestre sees it. */
    hidden: boolean('hidden').notNull().default(false),
    /** Who made it (drawings and areas are their maker's to change). */
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    /** The scene's seq when it last changed. */
    seq: bigint('seq', { mode: 'number' }).notNull(),
    deleted: boolean('deleted').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('vtt_items_scene_seq').on(t.sceneId, t.seq),
    check('vtt_items_kind', sql`${t.kind} in ('token', 'drawing', 'template', 'wall', 'light')`),
  ],
)

/**
 * What each person has already seen of a scene (the explored fog), as a small
 * PNG over the whole map. Only theirs: never sent to anyone else.
 */
export const vttFog = pgTable(
  'vtt_fog',
  {
    sceneId: uuid('scene_id')
      .notNull()
      .references(() => vttScenes.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** A data URL (image/png). */
    image: text('image').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sceneId, t.userId] }),
    check('vtt_fog_image', sql`char_length(${t.image}) <= 2000000`),
  ],
)

export type VttAssetRow = typeof vttAssets.$inferSelect
export type VttSceneRow = typeof vttScenes.$inferSelect
export type VttItemRow = typeof vttItems.$inferSelect

// ── Painel de sons ───────────────────────────────────────────────────────────

/**
 * The soundboard of a Portal: short sounds in the private Blob store that
 * anyone in one of its calls plays for everyone (packages/shared/src/soundboard.ts).
 */
export const portalSounds = pgTable(
  'portal_sounds',
  {
    /** Chosen by the app: it is part of the upload's pathname. */
    id: uuid('id').primaryKey(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => portals.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    emoji: text('emoji'),
    /** 0–1: how loud it plays for everyone. */
    volume: real('volume').notNull().default(1),
    durationMs: integer('duration_ms').notNull(),
    pathname: text('pathname').notNull(),
    contentType: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('portal_sounds_portal').on(t.portalId, t.createdAt),
    check('portal_sounds_name', sql`char_length(${t.name}) between 1 and 32`),
    check('portal_sounds_emoji', sql`${t.emoji} is null or char_length(${t.emoji}) <= 32`),
    check('portal_sounds_volume', sql`${t.volume} between 0 and 1`),
    check('portal_sounds_duration', sql`${t.durationMs} between 1 and 10000`),
  ],
)

export type PortalSoundRow = typeof portalSounds.$inferSelect
