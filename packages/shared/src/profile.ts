import { z } from 'zod'

/** Longest nickname an account can have. Mirrors the CHECK in apps/web/db/schema.ts. */
export const NICKNAME_MAX = 45
export const BIO_MAX = 190
export const STATUS_MESSAGE_MAX = 80

/**
 * A nickname character: letters (any script, accents included), digits, and
 * every visible character of the 256-character extended ASCII (Latin-1) set:
 * symbols like `! @ # [ ] ~ © ¿ ß ×`. Not its control characters, the
 * non-breaking space (0xA0) or the invisible soft hyphen (0xAD).
 */
const NICKNAME_CHAR = '[\\p{L}\\p{M}\\p{N}\\x21-\\x7E\\xA1-\\xAC\\xAE-\\xFF]'

/** Nickname characters with single spaces between words. */
const NICKNAME_PATTERN = new RegExp(`^${NICKNAME_CHAR}+(?: ${NICKNAME_CHAR}+)*$`, 'u')

/** Unicode code points, matching Postgres `char_length`. */
function codePoints(value: string): number {
  return Array.from(value).length
}

export const nicknameSchema = z
  .string()
  .trim()
  .min(1, 'Informe um nickname')
  .refine((v) => codePoints(v) <= NICKNAME_MAX, `Máximo de ${NICKNAME_MAX} caracteres`)
  .refine(
    (v) => NICKNAME_PATTERN.test(v),
    'Use letras, números, símbolos e espaços simples (sem emoji)',
  )

export const PROFILE_STATUSES = ['online', 'ocupado', 'offline'] as const
export const profileStatusSchema = z.enum(PROFILE_STATUSES)
export type ProfileStatus = z.infer<typeof profileStatusSchema>

export const bioSchema = z
  .string()
  .trim()
  .refine((v) => codePoints(v) <= BIO_MAX, `Máximo de ${BIO_MAX} caracteres`)

export const statusMessageSchema = z
  .string()
  .trim()
  .refine((v) => codePoints(v) <= STATUS_MESSAGE_MAX, `Máximo de ${STATUS_MESSAGE_MAX} caracteres`)

/** Fields a user may change on their own profile. */
export const profileUpdateSchema = z
  .object({
    nickname: nicknameSchema,
    bio: bioSchema,
    status: profileStatusSchema,
    statusMessage: statusMessageSchema,
    avatarUrl: z.string().url().max(1024).nullable(),
  })
  .partial()

export type ProfileUpdate = z.infer<typeof profileUpdateSchema>

/** A row of `public.profiles`, in the app's shape. */
export interface Profile {
  id: string
  nickname: string
  avatarUrl: string | null
  bio: string
  status: ProfileStatus
  statusMessage: string
  onboarded: boolean
}

/**
 * Turns a provider display name into a valid nickname: drops other characters,
 * collapses spaces and cuts to {@link NICKNAME_MAX}. `suffix` makes it unique.
 */
export function suggestNickname(raw: string | null | undefined, suffix = ''): string {
  const cleaned = (raw ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\x21-\x7E\xA1-\xAC\xAE-\xFF ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  const base = cleaned || 'Aventureiro'
  const room = NICKNAME_MAX - Array.from(suffix).length
  return Array.from(base).slice(0, room).join('').trim() + suffix
}

/** Error codes of the account endpoints (see ErrorResponse). */
export type AccountErrorCode = 'unauthorized' | 'nickname_taken' | 'last_account' | 'invalid_code'

/** `GET /api/me`: the signed-in account. */
export interface MeResponse {
  profile: Profile
  /** Providers linked to the account; at least one. */
  providers: ('google' | 'discord')[]
}

/** `POST /api/auth/exchange`: a new session for the app. */
export interface SessionResponse extends MeResponse {
  token: string
  expiresAt: string
}

/** `POST /api/account/claim-rooms`: rooms moved to the account, with their new owner keys. */
export interface ClaimRoomsResponse {
  rooms: { roomId: string; ownerKey: string }[]
}

/** What the server puts in a LiveKit participant's metadata for an account. */
export interface ParticipantAccountMeta {
  userId: string
  avatarUrl: string | null
  status: ProfileStatus
}

/**
 * LiveKit participant attribute set to `'1'` while the person is deafened
 * (hears nobody, microphone off), like Discord's headphone button.
 */
export const ATTR_DEAFENED = 'share.deaf'

/** Reads {@link ParticipantAccountMeta} from a participant's metadata, if present. */
export function parseParticipantMeta(
  metadata: string | undefined | null,
): ParticipantAccountMeta | null {
  if (!metadata) return null
  try {
    const raw: unknown = JSON.parse(metadata)
    if (!raw || typeof raw !== 'object') return null
    const { userId, avatarUrl, status } = raw as Record<string, unknown>
    if (typeof userId !== 'string') return null
    return {
      userId,
      avatarUrl: typeof avatarUrl === 'string' && /^https:\/\//.test(avatarUrl) ? avatarUrl : null,
      status: profileStatusSchema.safeParse(status).success ? (status as ProfileStatus) : 'online',
    }
  } catch {
    return null
  }
}
