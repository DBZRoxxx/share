import { z } from 'zod'
import { nicknameSchema, type ProfileStatus } from './profile'

/**
 * Amigos (friends), presence and Sussurros (direct messages). A
 * Sussurro is a channel of kind `dm` between two people: it uses the same
 * message, file and call routes as Portal channels.
 */

/** What someone is doing right now, shown to their amigos. */
export type Activity =
  | { kind: 'voice'; portalName: string; channelName: string }
  /** In a call from a Sussurro. */
  | { kind: 'call' }
  /** Seated (or watching) at a mesa. */
  | { kind: 'table'; portalName: string; tableName: string }
  | null

const shortText = z.string().trim().min(1).max(60)

export const activitySchema = z
  .union([
    z.object({ kind: z.literal('voice'), portalName: shortText, channelName: shortText }),
    z.object({ kind: z.literal('call') }),
    z.object({ kind: z.literal('table'), portalName: shortText, tableName: shortText }),
  ])
  .nullable()

export const presenceHeartbeatSchema = z.object({ activity: activitySchema.default(null) })

export interface Presence {
  status: ProfileStatus
  activity: Activity
}

/**
 * What others see: the status the person chose while the app is open, offline
 * when it isn't. Choosing "offline" is invisible mode: offline, no activity.
 */
export function effectivePresence(
  chosen: ProfileStatus,
  live: { activity: Activity } | null,
): Presence {
  if (!live || chosen === 'offline') return { status: 'offline', activity: null }
  return { status: chosen, activity: live.activity }
}

/** "Em voz: Saguão · Taverna", "Em chamada". */
export function activityLabel(activity: Activity): string | null {
  if (!activity) return null
  if (activity.kind === 'call') return 'Em chamada'
  if (activity.kind === 'table') return `Em sessão: ${activity.tableName}`
  return `Em voz: ${activity.channelName} · ${activity.portalName}`
}

export const friendRequestSchema = z.object({ nickname: nicknameSchema })
export const openWhisperSchema = z.object({ userId: z.string().uuid() })

export interface UserSummary {
  id: string
  nickname: string
  avatarUrl: string | null
  presence: Presence
}

/** `GET /api/friends` */
export interface FriendsResponse {
  friends: (UserSummary & { since: string })[]
  /** Asked to be the caller's amigo, with when they asked (ISO). */
  incoming: (UserSummary & { requestedAt: string })[]
  /** The caller asked them. */
  outgoing: UserSummary[]
  blocked: Omit<UserSummary, 'presence'>[]
}

export type FriendState = 'none' | 'friends' | 'incoming' | 'outgoing' | 'blocked' | 'blocked-by'

/** `GET /api/dms`: the caller's Sussurros, newest first. */
export interface DmThread {
  channelId: string
  /** LiveKit room for calls. */
  roomId: string
  other: UserSummary
  /** Seq of the newest message (0: none yet). */
  lastSeq: number
  /** How far the caller read. */
  readSeq: number
  /**
   * Seqs of the other person's messages the caller hasn't read yet (the newest
   * 100; reactions and edits left out). Absent from older servers.
   */
  unread?: number[]
  /** When the newest message was sent (null: none yet). */
  lastAt: string | null
  /**
   * A message request: someone who isn't the caller's amigo wrote first and
   * the caller hasn't accepted or answered yet. Shown in Solicitações.
   */
  request: boolean
  /**
   * The other way around: the caller wrote first to someone who isn't their
   * amigo, and they haven't accepted or answered yet. Shown in Solicitações
   * enviadas (refusing looks the same as not answering yet).
   */
  awaiting: boolean
}

/** `PATCH /api/dms/<channelId>`: accepts a message request, or refuses (hides) it. */
export const dmRespondSchema = z.object({ state: z.enum(['accepted', 'ignored']) })

export interface DmsResponse {
  threads: DmThread[]
}

/** `GET /api/users/<id>`: the profile card. */
export interface UserCard extends UserSummary {
  bio: string
  statusMessage: string
  friend: FriendState
  /** Portais both are in. */
  mutualPortals: { id: string; name: string; iconUrl: string | null; iconHue: number }[]
  /** The caller may send them a Sussurro. */
  canWhisper: boolean
  /** When they joined Tavernly. */
  memberSince: string
}

/** Why a call ended, told to the other side. */
export type RingEndReason = 'declined' | 'cancelled' | 'answered' | 'missed'
export const ringEndSchema = z.object({
  reason: z.enum(['declined', 'cancelled', 'answered', 'missed']),
})

/** Error codes of the social endpoints (see ErrorResponse). */
export type SocialErrorCode = 'user_not_found' | 'self' | 'blocked' | 'not_allowed'
