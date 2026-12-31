import { z } from 'zod'
import { CHAT_TEXT_MAX, gifSchema } from './chat'
import type { RollDetail, RolledDice, RollPart } from './dice'

/**
 * Chat protocol since v0.3: messages (text, GIF, file) and actions on them
 * (react, edit, delete, file-ready), stored on the server and replayed by
 * clients with `applyChatEvent`.
 *
 * Import it as `@share/shared/chat`. It is kept out of the package index on
 * purpose: the desktop main process bundles that index, and any change to it
 * changes the app's shell hash and turns an interface-only release into a
 * full update. `./chat` (the v0.2 wire format) must stay as it is for the
 * same reason.
 */

export {
  CHAT_SYNC_MAX,
  CHAT_TEXT_MAX,
  chatHistorySchema,
  gifQuerySchema,
  gifSchema,
  isEmojiOnly,
  isGifMediaUrl,
  parseChatHistory,
  type ChatHistory,
  type Gif,
  type GifPage,
} from './chat'

/** Messages kept in memory per room. */
export const CHAT_HISTORY_MAX = 500
/** Largest file that can be attached to a message. */
export const ATTACHMENT_MAX = 100 * 1024 * 1024
/** Chat and attachments are kept this long after a room's last message. */
export const CHAT_RETENTION_DAYS = 7
/** Events (messages and actions) kept per room on the server. */
export const CHAT_EVENTS_MAX = 5000
/** Events per request when syncing with the server. */
export const CHAT_BATCH_MAX = 50
export const REPLY_SNIPPET_MAX = 140

export const eventIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

const base = {
  v: z.literal(1),
  id: eventIdSchema,
  ts: z.number().int().positive(),
}

/** Quote of the message being replied to, embedded so it survives the original. */
export const replyToSchema = z.object({
  id: eventIdSchema,
  from: z.string().max(64),
  fromName: z.string().max(64),
  kind: z.enum(['text', 'gif', 'image', 'file']),
  snippet: z.string().max(REPLY_SNIPPET_MAX),
})

export type ReplyTo = z.infer<typeof replyToSchema>

const THUMB_RE = /^data:image\/(?:jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$/

export const attachmentSchema = z.object({
  id: eventIdSchema,
  name: z.string().trim().min(1).max(200),
  size: z.number().int().min(0).max(ATTACHMENT_MAX),
  mime: z.string().max(127),
  width: z.number().int().positive().max(20_000).optional(),
  height: z.number().int().positive().max(20_000).optional(),
  /** Small JPEG preview for images, shown until the full file is downloaded. */
  thumb: z
    .string()
    .max(64 * 1024)
    .regex(THUMB_RE)
    .optional(),
})

export type Attachment = z.infer<typeof attachmentSchema>

const messageBase = { ...base, replyTo: replyToSchema.optional() }

const flavorSchema = z.string().max(40).optional()
const hitSchema = z.enum(['success', 'failure']).optional()

const rolledModifiersSchema = z
  .array(
    z.object({
      m: z.enum([
        ...(['k', 'kh', 'kl', 'd', 'dl', 'dh', 'r', 'rr', 'x', 'xo', 'min', 'max'] as const),
        ...(['cs', 'cf', 'even', 'odd', 'df', 'sf', 'ms', 'c'] as const),
      ]),
      limit: z.number().optional(),
      op: z.enum(['=', '>', '>=', '<', '<=']).optional(),
      to: z.number().optional(),
    }),
  )
  .max(10)

const rolledDiceSchema: z.ZodType<RolledDice> = z.object({
  t: z.literal('dice'),
  count: z.number(),
  die: z.enum(['d', 'c', 'f']),
  sides: z.number(),
  mods: rolledModifiersSchema,
  dice: z
    .array(
      z.object({
        v: z.number(),
        was: z.number().optional(),
        out: z.enum(['drop', 'reroll']).optional(),
        boom: z.boolean().optional(),
        extra: z.boolean().optional(),
        hit: hitSchema,
        n: z.number().optional(),
      }),
    )
    .max(200),
  total: z.number(),
  base: z.number().optional(),
  flavor: flavorSchema,
})

const rollPartSchema: z.ZodType<RollPart> = z.lazy(() =>
  z.union([
    z.object({ t: z.literal('op'), v: z.string().max(10) }),
    z.object({ t: z.literal('num'), v: z.number(), flavor: flavorSchema }),
    rolledDiceSchema,
    z.object({
      t: z.literal('pool'),
      items: z
        .array(
          z.object({
            parts: z.array(rollPartSchema).max(200),
            total: z.number(),
            out: z.boolean().optional(),
            hit: hitSchema,
          }),
        )
        .max(10),
      mods: rolledModifiersSchema,
      total: z.number(),
      flavor: flavorSchema,
    }),
  ]),
)

const rollDetailSchema: z.ZodType<RollDetail> = z.object({
  expr: z.string().max(400),
  total: z.number(),
  parts: z.array(rollPartSchema).max(200),
  setup: z.array(rolledDiceSchema).max(10).optional(),
  capped: z.boolean().optional(),
})

/**
 * A dice roll as rolled by the server (see dice.ts). `terms`, `modifier` and
 * `total` are what apps up to 0.46 read, and their limits stay for them;
 * `detail` is everything that happened (rolls made before it have none).
 */
export const rollResultSchema = z.object({
  terms: z
    .array(
      z.object({
        dice: z.number().int().min(1).max(50),
        sides: z.number().int().min(2).max(1000),
        results: z.array(z.number().int()).max(50),
        kept: z.array(z.boolean()).max(50),
        negative: z.boolean(),
      }),
    )
    .max(10),
  modifier: z.number().int(),
  total: z.number().int(),
  /** One this app can't read (a newer one's) leaves the plain result. */
  detail: rollDetailSchema.optional().catch(undefined),
})

export type RollResult = z.infer<typeof rollResultSchema>

/** Payload of a chat message on the wire (the author comes from the transport). */
export const chatPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    ...messageBase,
    kind: z.literal('text'),
    text: z.string().trim().min(1).max(CHAT_TEXT_MAX),
  }),
  z.object({ ...messageBase, kind: z.literal('gif'), gif: gifSchema }),
  z.object({
    ...messageBase,
    kind: z.literal('file'),
    text: z.string().trim().max(CHAT_TEXT_MAX).optional(),
    file: attachmentSchema,
  }),
  /**
   * A dice roll at a mesa. Only the server writes these (clients can't fake a
   * result). `to` is who sees a private one: the roller alone (`self`) or with
   * the Mestre (`gm`). For anyone else its `result` is null.
   */
  z.object({
    ...messageBase,
    kind: z.literal('roll'),
    expr: z.string().max(80),
    label: z.string().trim().max(80).optional(),
    result: rollResultSchema.nullable(),
    to: z.enum(['self', 'gm']).optional().catch(undefined),
  }),
])

export type ChatPayload = z.infer<typeof chatPayloadSchema>

const actionBase = { ...base, target: eventIdSchema }

/** Changes to an existing message. */
export const chatActionSchema = z.discriminatedUnion('kind', [
  /** One reaction per person (like WhatsApp); null removes it. */
  z.object({
    ...actionBase,
    kind: z.literal('react'),
    emoji: z.string().min(1).max(16).nullable(),
  }),
  z.object({ ...actionBase, kind: z.literal('edit'), text: z.string().trim().max(CHAT_TEXT_MAX) }),
  z.object({ ...actionBase, kind: z.literal('delete') }),
  /** The attachment finished uploading and can be downloaded. */
  z.object({ ...actionBase, kind: z.literal('file-ready') }),
])

export type ChatAction = z.infer<typeof chatActionSchema>

export const chatEventSchema = z.union([chatPayloadSchema, chatActionSchema])

export type ChatEvent = ChatPayload | ChatAction

/** Event kinds that change a message instead of being one (the server's SQL uses them too). */
export const CHAT_ACTION_KINDS = [
  'react',
  'edit',
  'delete',
  'file-ready',
] as const satisfies readonly ChatAction['kind'][]

export const isChatAction = (event: ChatEvent): event is ChatAction =>
  (CHAT_ACTION_KINDS as readonly string[]).includes(event.kind)

/**
 * The character someone speaks as at a mesa, as it was when they sent the
 * message (the server writes it).
 */
export interface ChatSpeaker {
  id: string
  name: string
  portraitUrl: string | null
}

/** An event with its author, as stored on the server and replayed by clients. */
export interface ChatEnvelope {
  /** Server order; absent for events received live before the server saw them. */
  seq?: number
  from: string
  fromName: string
  /** Messages at a mesa: the character the author spoke as. */
  as?: ChatSpeaker
  event: ChatEvent
}

export interface ChatEventsResponse {
  events: (ChatEnvelope & { seq: number })[]
  /** Seq of the last event returned (pass back as `after`). */
  cursor: number
  /** More events after `cursor`: ask again. */
  more: boolean
  /** Server time (ms since epoch), so clients can stamp events with it. */
  now?: number
}

export const chatPostSchema = z.object({
  events: z.array(z.unknown()).min(1).max(CHAT_BATCH_MAX),
})

export interface ChatPostResponse {
  /** Ids the server stored now or already had. */
  accepted: string[]
  /** Ids refused for good (invalid, not the author…); do not retry them. */
  rejected: { id: string; reason: string }[]
  /** Server time (ms since epoch), so clients can stamp events with it. */
  now?: number
}

export interface ChatFileUrlResponse {
  url: string
  /** ms since epoch */
  expiresAt: number
}

export interface ChatMessage {
  payload: ChatPayload
  /** LiveKit identity of the author. */
  from: string
  /** Display name at the time the message was sent (for authors who already left). */
  fromName: string
  /** At a mesa, the character they spoke as. */
  as?: ChatSpeaker
  /** identity → emoji */
  reactions?: Record<string, string>
  editedAt?: number
  deleted?: boolean
  /** For attachments: the upload finished. */
  uploaded?: boolean
}

export function parseChatPayload(raw: string): ChatPayload | null {
  try {
    const result = chatPayloadSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : null
  } catch {
    return null
  }
}

export function parseChatEvent(raw: string): ChatEvent | null {
  try {
    const result = chatEventSchema.safeParse(JSON.parse(raw))
    return result.success ? result.data : null
  } catch {
    return null
  }
}

/** Merges messages by id, sorted by timestamp, keeping the newest `max`. */
export function mergeChatMessages(
  current: ChatMessage[],
  incoming: ChatMessage[],
  max = CHAT_HISTORY_MAX,
): ChatMessage[] {
  const byId = new Map(current.map((m) => [m.payload.id, m]))
  let changed = false
  for (const m of incoming) {
    if (byId.has(m.payload.id)) continue
    byId.set(m.payload.id, m)
    changed = true
  }
  if (!changed) return current
  const merged = [...byId.values()].sort(
    (a, b) => a.payload.ts - b.payload.ts || a.payload.id.localeCompare(b.payload.id),
  )
  return merged.length > max ? merged.slice(merged.length - max) : merged
}

export type ApplyResult =
  | { status: 'applied'; messages: ChatMessage[] }
  /**
   * Already known, but the server's copy says more: another time (the author's
   * clock was off), the character they spoke as, or the result of a private
   * roll. Not a new message.
   */
  | { status: 'updated'; messages: ChatMessage[] }
  /** Already known; nothing changed. */
  | { status: 'duplicate' }
  /** The target message is not known (yet). */
  | { status: 'pending' }
  | { status: 'rejected'; reason: string }

const sameSpeaker = (a: ChatSpeaker | undefined, b: ChatSpeaker | undefined) =>
  a?.id === b?.id && a?.name === b?.name && a?.portraitUrl === b?.portraitUrl

/**
 * Folds one event into the message list. Pure and idempotent, used both for
 * live events and when replaying the server log. Edits, deletes and upload
 * confirmations are only accepted from the message's author.
 */
export function applyChatEvent(
  messages: ChatMessage[],
  { seq, from, fromName, as, event }: ChatEnvelope,
  max = CHAT_HISTORY_MAX,
): ApplyResult {
  if (!isChatAction(event)) {
    const known = messages.findIndex((m) => m.payload.id === event.id)
    if (known !== -1) {
      const current = messages[known]!
      // The server's copy (with seq) has what everyone else sees: take it.
      if (seq === undefined) return { status: 'duplicate' }
      const { payload } = current
      // A private roll comes twice to those who see it: with and without its result.
      const result =
        payload.kind === 'roll' && !payload.result && event.kind === 'roll' ? event.result : null
      if (payload.ts === event.ts && !result && sameSpeaker(current.as, as)) {
        return { status: 'duplicate' }
      }
      const { as: _before, ...message } = current
      const updated: ChatMessage = {
        ...message,
        ...(as && { as }),
        payload: { ...payload, ts: event.ts, ...(result && { result }) } as ChatPayload,
      }
      const rest = messages.filter((_, i) => i !== known)
      return { status: 'updated', messages: mergeChatMessages(rest, [updated], max) }
    }
    return {
      status: 'applied',
      messages: mergeChatMessages(
        messages,
        [{ payload: event, from, fromName, ...(as && { as }) }],
        max,
      ),
    }
  }

  const index = messages.findIndex((m) => m.payload.id === event.target)
  if (index === -1) return { status: 'pending' }
  const target = messages[index]!
  if (target.deleted) return { status: 'duplicate' }

  let next: ChatMessage
  switch (event.kind) {
    case 'react': {
      if ((target.reactions?.[from] ?? null) === event.emoji) return { status: 'duplicate' }
      const reactions = { ...target.reactions }
      if (event.emoji) reactions[from] = event.emoji
      else delete reactions[from]
      next = { ...target, reactions }
      break
    }
    case 'edit': {
      if (target.from !== from) return { status: 'rejected', reason: 'not the author' }
      const { payload } = target
      if (payload.kind === 'text') {
        if (!event.text) return { status: 'rejected', reason: 'empty text' }
        if (payload.text === event.text) return { status: 'duplicate' }
        next = { ...target, payload: { ...payload, text: event.text }, editedAt: event.ts }
      } else if (payload.kind === 'file') {
        const text = event.text || undefined
        if (payload.text === text) return { status: 'duplicate' }
        next = { ...target, payload: { ...payload, text }, editedAt: event.ts }
      } else {
        return { status: 'rejected', reason: 'not editable' }
      }
      break
    }
    case 'delete':
      if (target.from !== from) return { status: 'rejected', reason: 'not the author' }
      if (target.payload.kind === 'roll') return { status: 'rejected', reason: 'rolls stay' }
      next = { ...target, deleted: true, reactions: {} }
      break
    case 'file-ready':
      if (target.from !== from) return { status: 'rejected', reason: 'not the author' }
      if (target.payload.kind !== 'file') return { status: 'rejected', reason: 'not a file' }
      if (target.uploaded) return { status: 'duplicate' }
      next = { ...target, uploaded: true }
      break
  }
  const copy = messages.slice()
  copy[index] = next
  return { status: 'applied', messages: copy }
}

export const isImageMime = (mime: string) => /^image\/(?:png|jpeg|gif|webp|bmp|avif)$/.test(mime)

const clip = (s: string, max = REPLY_SNIPPET_MAX) =>
  s.length > max ? `${s.slice(0, max - 1)}…` : s

/** Short text describing a message (notifications, reply quotes). */
export function messageSnippet(payload: ChatPayload): { kind: ReplyTo['kind']; snippet: string } {
  switch (payload.kind) {
    case 'text':
      return { kind: 'text', snippet: clip(payload.text) }
    case 'gif':
      return { kind: 'gif', snippet: 'GIF' }
    case 'roll': {
      // Replies carry this to everyone: a private roll never tells its result.
      const what =
        payload.result && !payload.to
          ? `${payload.expr} = ${payload.result.total}`
          : 'rolagem oculta'
      return { kind: 'text', snippet: clip(payload.label ? `${payload.label}: ${what}` : what) }
    }
    case 'file': {
      const image = isImageMime(payload.file.mime)
      return {
        kind: image ? 'image' : 'file',
        snippet: clip(payload.text || (image ? 'Foto' : payload.file.name)),
      }
    }
  }
}

/** Removes characters Windows does not allow in file names. */
export function sanitizeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_')
    .replace(/[. ]+$/, '')
    .trim()
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(cleaned) ? `_${cleaned}` : cleaned
  return (safe || 'arquivo').slice(0, 200)
}

const DAY_MS = 86_400_000

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function sameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b)
}

const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' })
const dayMonth = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' })
const dayMonthYear = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** "Hoje", "Ontem", the weekday within the last week, then the date. */
export function dayLabel(ts: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(ts)) / DAY_MS)
  if (days === 0) return 'Hoje'
  if (days === 1) return 'Ontem'
  if (days > 1 && days < 7) {
    const name = weekday.format(ts)
    return name.charAt(0).toUpperCase() + name.slice(1)
  }
  return new Date(ts).getFullYear() === new Date(now).getFullYear()
    ? dayMonth.format(ts)
    : dayMonthYear.format(ts)
}
