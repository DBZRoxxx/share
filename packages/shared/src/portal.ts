import { z } from 'zod'
import type { ChatEnvelope } from './chat-protocol'
import type { ProfileStatus } from './profile'
import type { RingEndReason } from './social'
import type { TableNote, TableSummary } from './table'
import type { RollResult } from './chat-protocol'
import { PROTOCOL, ROOM_ID_ALPHABET } from './room'
import { PORTAL_CLASSES_MAX, type PortalClass } from './permissions'

/**
 * Portais: a group's place with text channels and voice channels (and, later,
 * mesas). Everything here is shared by the web API and the desktop app.
 */

export const PORTAL_NAME_MAX = 50
export const PORTAL_DESCRIPTION_MAX = 190
export const CHANNEL_NAME_MAX = 40
export const CHANNEL_TOPIC_MAX = 120
/** Channels of each kind a Portal can have. */
export const PORTAL_CHANNELS_MAX = 50
/** Attachments in text channels expire after this many days; messages stay. */
export const CHANNEL_FILE_RETENTION_DAYS = 30

const codePoints = (v: string) => Array.from(v).length
const SINGLE_SPACES = /^\S+(?: \S+)*$/

export const portalNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao Portal')
  .refine((v) => codePoints(v) <= PORTAL_NAME_MAX, `Máximo de ${PORTAL_NAME_MAX} caracteres`)
  .refine((v) => SINGLE_SPACES.test(v), 'Sem espaços repetidos')

export const portalDescriptionSchema = z
  .string()
  .trim()
  .refine(
    (v) => codePoints(v) <= PORTAL_DESCRIPTION_MAX,
    `Máximo de ${PORTAL_DESCRIPTION_MAX} caracteres`,
  )

/** Letters (any script), digits, spaces between words, `-` and `_`. */
const CHANNEL_NAME_PATTERN = /^[\p{L}\p{M}\p{N}_-]+(?: [\p{L}\p{M}\p{N}_-]+)*$/u

export const channelNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao canal')
  .refine((v) => codePoints(v) <= CHANNEL_NAME_MAX, `Máximo de ${CHANNEL_NAME_MAX} caracteres`)
  .refine((v) => CHANNEL_NAME_PATTERN.test(v), 'Use letras, números, espaço, - ou _')

export const channelTopicSchema = z
  .string()
  .trim()
  .refine((v) => codePoints(v) <= CHANNEL_TOPIC_MAX, `Máximo de ${CHANNEL_TOPIC_MAX} caracteres`)

export const CHANNEL_KINDS = ['text', 'voice'] as const
export const channelKindSchema = z.enum(CHANNEL_KINDS)
export type ChannelKind = z.infer<typeof channelKindSchema>

/** `invite`: anyone with a valid invite joins; `approval`: someone with Aprovar entradas accepts each person. */
export const JOIN_MODES = ['invite', 'approval'] as const
export const joinModeSchema = z.enum(JOIN_MODES)
export type JoinMode = z.infer<typeof joinModeSchema>

export const portalHueSchema = z.number().int().min(0).max(359)

/** "Começar com" on the new Portal screen. Only a starting point. */
export const PORTAL_TEMPLATES = {
  grupo: {
    label: 'Grupo de jogo',
    hint: '#geral, #avisos e a voz Saguão',
    channels: [
      { kind: 'text', name: 'geral', topic: 'Recados do Portal, combinados e conversa solta' },
      { kind: 'text', name: 'avisos', topic: 'Datas de sessão e novidades' },
      { kind: 'voice', name: 'Saguão', topic: '' },
    ],
  },
  conversa: {
    label: 'Só conversa',
    hint: '#geral e a voz Geral',
    channels: [
      { kind: 'text', name: 'geral', topic: '' },
      { kind: 'voice', name: 'Geral', topic: '' },
    ],
  },
  vazio: {
    label: 'Do zero',
    hint: 'Só #geral; o resto vocês criam',
    channels: [{ kind: 'text', name: 'geral', topic: '' }],
  },
} as const satisfies Record<
  string,
  { label: string; hint: string; channels: { kind: ChannelKind; name: string; topic: string }[] }
>
export type PortalTemplate = keyof typeof PORTAL_TEMPLATES
export const portalTemplateSchema = z.enum(
  Object.keys(PORTAL_TEMPLATES) as [PortalTemplate, ...PortalTemplate[]],
)

export const portalCreateSchema = z.object({
  name: portalNameSchema,
  description: portalDescriptionSchema.default(''),
  iconHue: portalHueSchema,
  template: portalTemplateSchema,
  joinMode: joinModeSchema.default('invite'),
})
export type PortalCreate = z.input<typeof portalCreateSchema>

export const portalUpdateSchema = z
  .object({
    name: portalNameSchema,
    description: portalDescriptionSchema,
    iconHue: portalHueSchema,
    iconUrl: z.string().url().max(1024).nullable(),
    joinMode: joinModeSchema,
  })
  .partial()
export type PortalUpdate = z.infer<typeof portalUpdateSchema>

/** Members a private channel can be created with; more can be added later. */
export const PRIVATE_CHANNEL_MEMBERS_MAX = 100

export const channelCreateSchema = z.object({
  kind: channelKindSchema,
  name: channelNameSchema,
  topic: channelTopicSchema.default(''),
  /** Only the Classes and members below (and whoever creates it) see it. */
  private: z.boolean().default(false),
  classIds: z.array(z.string().uuid()).max(PORTAL_CLASSES_MAX).default([]),
  userIds: z.array(z.string().uuid()).max(PRIVATE_CHANNEL_MEMBERS_MAX).default([]),
})
export type ChannelCreate = z.input<typeof channelCreateSchema>

export const channelUpdateSchema = z
  .object({ name: channelNameSchema, topic: channelTopicSchema })
  .partial()
export type ChannelUpdate = z.infer<typeof channelUpdateSchema>

export const channelOrderSchema = z.object({
  ids: z
    .array(z.string().uuid())
    .min(1)
    .max(PORTAL_CHANNELS_MAX * 2),
})

// ── Invites ──────────────────────────────────────────────────────────────────

export const INVITE_CODE_LENGTH = 8
const INVITE_CODE_RE = new RegExp(`^[${ROOM_ID_ALPHABET}]{${INVITE_CODE_LENGTH}}$`)
export const inviteCodeSchema = z.string().regex(INVITE_CODE_RE)

/** How long a new invite lasts, in minutes; null never expires. */
export const INVITE_EXPIRY_OPTIONS = [30, 60, 1440, 10080, null] as const
/** How many times a new invite can be used; null has no limit. */
export const INVITE_USES_OPTIONS = [1, 5, 10, 25, null] as const

export const inviteCreateSchema = z.object({
  expiresInMinutes: z
    .union([z.literal(30), z.literal(60), z.literal(1440), z.literal(10080), z.null()])
    .default(10080),
  maxUses: z
    .union([z.literal(1), z.literal(5), z.literal(10), z.literal(25), z.null()])
    .default(null),
})
export type InviteCreate = z.input<typeof inviteCreateSchema>

export function isInviteCode(value: string): boolean {
  return INVITE_CODE_RE.test(value)
}

/** Lowercases and drops dashes and spaces; null when it is not a code. */
export function normalizeInviteCode(value: string): string | null {
  const cleaned = value.trim().toLowerCase().replace(/[\s-]/g, '')
  return isInviteCode(cleaned) ? cleaned : null
}

/** How a code is shown: upper case, e.g. `K7MQ2XPA`. */
export function formatInviteCode(code: string): string {
  return code.toUpperCase()
}

export function portalInviteUrl(webBaseUrl: string, code: string): string {
  return `${webBaseUrl.replace(/\/+$/, '')}/c/${code}`
}

export function portalInviteDeepLink(code: string): string {
  return `${PROTOCOL}://invite/${code}`
}

/**
 * Accepts what people paste to join a Portal: the code (any case, with dashes),
 * the https link (`https://host/c/<code>`) or the deep link (`share://invite/<code>`).
 */
export function parseInviteInput(input: string): string | null {
  const value = input.trim()
  if (!value) return null
  const direct = normalizeInviteCode(value)
  if (direct) return direct

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol === `${PROTOCOL}:` || url.protocol === 'share-dev:') {
    // share://invite/<code> → host "invite", pathname "/<code>"
    const parts = [url.hostname, ...url.pathname.split('/')].filter(Boolean)
    if (parts[0] !== 'invite' || !parts[1]) return null
    return normalizeInviteCode(decodeURIComponent(parts[1]))
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') {
    const match = url.pathname.match(/^\/c\/([^/]+)\/?$/)
    return match?.[1] ? normalizeInviteCode(decodeURIComponent(match[1])) : null
  }
  return null
}

// ── API shapes ───────────────────────────────────────────────────────────────

export interface PortalChannel {
  id: string
  portalId: string
  /** `table`: a mesa (created through /api/portals/<id>/tables). */
  kind: ChannelKind | 'table'
  name: string
  topic: string
  position: number
  /** LiveKit room of a voice channel. */
  roomId: string | null
  /** Seq of the newest message in a text channel (0 when empty). */
  lastSeq: number
  /** For mesas: sessions and systems at a glance. */
  table?: TableSummary
  /** The caller's permission bits in this channel (see @share/shared/permissions). */
  permissions: number
  /** Hidden from @todos (missing from older servers). */
  private?: boolean
}

export interface Portal {
  id: string
  name: string
  description: string
  iconUrl: string | null
  iconHue: number
  joinMode: JoinMode
  ownerId: string
  memberCount: number
}

export interface PortalSummary extends Portal {
  /** The caller's permission bits in the Portal (see @share/shared/permissions). */
  permissions: number
  /** The caller's Classes (@todos is implied, not listed). */
  classIds: string[]
  /** Every Class of the Portal, top first, @todos last. */
  classes: PortalClass[]
  /** Only the channels the caller can see. */
  channels: PortalChannel[]
  /** Last read seq per text channel id, for unread counts. */
  reads: Record<string, number>
  /**
   * Seqs of the caller's unread mentions (`@nickname`, `@here`) per channel
   * id; one is read once the read seq passes it.
   */
  mentions: Record<string, number[]>
}

/** `GET /api/portals` */
export interface PortalsResponse {
  portals: PortalSummary[]
  /** Portals the caller asked to join and are waiting for approval. */
  pending: Pick<Portal, 'id' | 'name' | 'iconUrl' | 'iconHue'>[]
  /** Who is in each voice channel (by channel id) right now; empty ones are left out. */
  voice: Record<string, VoiceParticipant[]>
}

export interface PortalMember {
  userId: string
  nickname: string
  avatarUrl: string | null
  status: ProfileStatus
  /** Their Classes (@todos is implied, not listed). */
  classIds: string[]
  pending: boolean
  owner: boolean
  joinedAt: string
}

export interface MembersResponse {
  members: PortalMember[]
}

/** `GET /api/portals/<id>/bans` */
export interface BansResponse {
  bans: PortalBan[]
}

export interface PortalBan {
  userId: string
  nickname: string
  avatarUrl: string | null
  bannedBy: string | null
  createdAt: string
}

export interface PortalInvite {
  code: string
  createdBy: { id: string; nickname: string } | null
  maxUses: number | null
  uses: number
  expiresAt: string | null
  createdAt: string
}

export interface InvitesResponse {
  invites: PortalInvite[]
}

export type InviteState =
  'ok' | 'expired' | 'exhausted' | 'revoked' | 'member' | 'pending' | 'banned'

/** `GET /api/invites/<code>`: what the person who received the invite sees. */
export interface InvitePreview {
  code: string
  state: InviteState
  portal: Pick<
    Portal,
    'id' | 'name' | 'description' | 'iconUrl' | 'iconHue' | 'memberCount' | 'joinMode'
  >
  inviter: { nickname: string; avatarUrl: string | null } | null
  expiresAt: string | null
}

/** `POST /api/invites/<code>/accept` */
/** `POST /api/portals` and `GET /api/portals/<id>` */
export interface PortalResponse {
  portal: PortalSummary
}

/** `POST /api/channels/<id>/token`: joins a voice channel. */
export interface VoiceTokenResponse {
  token: string
  url: string
  roomId: string
}

export interface InviteAcceptResponse {
  portalId: string
  /** True when someone still has to accept the person. */
  pending: boolean
}

export interface VoiceParticipant {
  identity: string
  name: string
  avatarUrl: string | null
  /** No microphone, or it is muted. */
  muted: boolean
  /** Hears nobody (and their microphone is off). */
  deafened: boolean
  camera: boolean
  /** Sharing their screen ("AO VIVO"). */
  screen: boolean
}

export const voiceMoveSchema = z.object({ toChannelId: z.string().uuid() })
/** How long a move waits for the person's app to follow it. */
export const VOICE_MOVE_TTL_S = 60

/** `GET /api/portals/<id>/voice`: who is in each voice channel (by channel id). */
export interface VoiceResponse {
  channels: Record<string, VoiceParticipant[]>
}

// ── Stream previews ──────────────────────────────────────────────────────────

/**
 * While someone shares their screen in a Portal call, their app sends a small
 * frame of it now and then, so people who see the channel get a preview on
 * their profile card (like Discord). Kept only for a moment after the last one.
 */
export const STREAM_PREVIEW_TYPES = ['image/webp', 'image/jpeg'] as const
export const STREAM_PREVIEW_MAX_BYTES = 200 * 1024
/** Width of the frame the app sends. */
export const STREAM_PREVIEW_WIDTH = 480
/** How often the app sends a new frame while sharing. */
export const STREAM_PREVIEW_EVERY_MS = 20_000
/** How long the server keeps the last frame (a few missed sends, then it is gone). */
export const STREAM_PREVIEW_TTL_S = 70

/** `GET /api/channels/<id>/stream-preview/<user>`: the last frame of their screen. */
export interface StreamPreviewResponse {
  /** A `data:` URL of the image. */
  image: string
  /** When it was taken (server time, ms). */
  at: number
}

// ── Realtime ─────────────────────────────────────────────────────────────────

/** Realtime channel with everything that happens in a Portal. */
export const portalRealtimeChannel = (portalId: string) => `portal-${portalId}`
/** Realtime channel with what concerns one person (added to or removed from a Portal). */
export const userRealtimeChannel = (userId: string) => `user-${userId}`

/**
 * What the server publishes about a Portal. Messages carry the stored envelopes
 * so clients can show them right away; anything else is a hint to refetch.
 */
export type PortalEvent =
  /** New messages of a channel every member can see (see `channel-messages` for the others). */
  | ({ type: 'messages' } & ChannelMessages)
  | { type: 'channels' }
  | { type: 'portal' }
  | { type: 'deleted' }
  | { type: 'members' }
  | { type: 'voice'; channelId: string }
  /** Someone in the Portal came online, went offline or changed what they are doing. */
  | { type: 'members-presence' }
  /** A mesa changed: members, tags, scene, session. */
  | { type: 'table'; channelId: string }
  /** The sheets (templates) of a mesa changed: added, edited, published. */
  | { type: 'sheets'; channelId: string }
  /** Items of a mesa's scene changed; clients fetch what is newer than their seq. */
  | { type: 'vtt'; channelId: string; sceneId: string; seq: number }
  /** A mesa's scenes changed: added, renamed, configured, another one active. */
  | { type: 'vtt-scenes'; channelId: string }
  /** The Mestre covered a scene with fog again. */
  | { type: 'vtt-fog'; channelId: string; sceneId: string }
  /** Someone is typing in a channel every member can see. */
  | ({ type: 'typing' } & TypingSignal)

/** While someone types, their client says so this often. */
export const TYPING_SEND_MS = 3000
/** How long "typing" shows after the last signal (a message from them ends it at once). */
export const TYPING_TTL_MS = 6000

/** Someone is writing in a text channel, a mesa or a Sussurro (not stored). */
export interface TypingSignal {
  channelId: string
  from: { id: string; nickname: string }
  /** Server time (ms) it was sent: signals replayed after a reconnect are stale. */
  ts: number
}

/** New stored events of a Portal channel. */
export interface ChannelMessages {
  channelId: string
  envelopes: (ChatEnvelope & { seq: number })[]
  /** User ids each new message (by seq) mentions, `@here` included. */
  mentioned?: Record<number, string[]>
}

/** What the server publishes to one person. */
export type UserEvent =
  | { type: 'portals' }
  /** New messages of a channel only some members can see, to each of them. */
  | ({ type: 'channel-messages'; portalId: string } & ChannelMessages)
  /** Amigos or requests changed (or one of them changed presence). */
  | { type: 'friends' }
  /** Someone asked to join a Portal (to those who approve its members). */
  | {
      type: 'join-request'
      portalId: string
      portalName: string
      /** `avatarUrl` is missing from older servers. */
      user: { id: string; nickname: string; avatarUrl?: string | null }
    }
  /** A Sussurro was opened with the person. */
  | { type: 'dms' }
  | { type: 'dm-messages'; channelId: string; envelopes: (ChatEnvelope & { seq: number })[] }
  /** Someone is typing in a Sussurro with the person, or in a channel only some members see. */
  | ({ type: 'typing' } & TypingSignal)
  | {
      type: 'ring'
      channelId: string
      from: { id: string; nickname: string; avatarUrl: string | null }
    }
  | { type: 'ring-end'; channelId: string; reason: RingEndReason }
  /** Someone moved the person to another voice channel: their app switches calls. */
  | {
      type: 'voice-move'
      portalId: string
      /** The channel they were in; an app that is no longer there does nothing. */
      from: string
      /** Where to: they may not see it otherwise, then it is for this call only. */
      channel: PortalChannel
      by: string
      /** Server time (ms): events are replayed after a reconnect. */
      ts: number
    }
  /** A note (whisper at a mesa) sent to or by the person. */
  | { type: 'table-note'; note: TableNote }
  /** Someone rolled for the Mestre (to the mesa's Mestre only). */
  | {
      type: 'secret-roll'
      channelId: string
      from: { id: string; nickname: string }
      expr: string
      label?: string
      result: RollResult
      /** The roll in the mesa's chat, with its result. */
      envelope?: ChatEnvelope & { seq: number }
    }
  /** A character changed or was deleted (to its owner and the mesa's Mestre only). */
  | { type: 'character'; id: string; channelId: string; deleted?: boolean }
  /** A Mestre published a sheet at a mesa the person sits at. */
  | {
      type: 'sheet-published'
      channelId: string
      templateId: string
      name: string
      tableName: string
    }
  /**
   * A message in a voice channel's chat mentions the person, who is not in the
   * call (those in it hear of it there). `seq` is the message's place in the
   * call chat's log; the mention stays until the person reads that chat.
   */
  | {
      type: 'voice-mention'
      portalId: string
      channelId: string
      seq: number
      envelope: ChatEnvelope
    }

export const portalEventSchema = z.custom<PortalEvent>(
  (v) => typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string',
)
export const userEventSchema = z.custom<UserEvent>(
  (v) => typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string',
)

/** Error codes of the Portal endpoints (see ErrorResponse). */
export type PortalErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invite_invalid'
  | 'too_many_channels'
  | 'last_text_channel'
  | 'too_many_classes'
  | 'outdated'
