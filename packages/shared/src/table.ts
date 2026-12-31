import { z } from 'zod'
import { DICE_EXPR_MAX, diceProblem } from './dice'
import type { ProfileStatus } from './profile'
import type { ChatEnvelope, RollResult } from './chat-protocol'

/**
 * Mesas: where a Portal plays. A mesa is a channel of kind `table` with its
 * own members, each with a tag (Mestre, Jogador, Espectador) and maybe Admin,
 * valid only at that mesa.
 */

export const TABLE_NAME_MAX = 40
export const TABLE_NOTE_MAX = 500
export const TABLE_SESSION_NOTE_MAX = 120

export interface QuickRoll {
  label: string
  expr: string
}

/**
 * The systems a mesa can be created with: D&D 5e (its SRD is open, so Tavernly
 * ships a full sheet) or the group's own system, whose sheet the Mestre builds.
 */
export const TABLE_SYSTEMS = {
  dnd5e: {
    name: 'D&D 5e (SRD)',
    blurb: 'Ficha pronta, com as regras abertas do SRD 5.1.',
    quick: [
      { label: 'd20', expr: '1d20' },
      { label: 'Vantagem', expr: '2d20kh1' },
      { label: 'Desvantagem', expr: '2d20kl1' },
      { label: 'd4', expr: '1d4' },
      { label: 'd6', expr: '1d6' },
      { label: 'd8', expr: '1d8' },
      { label: 'd10', expr: '1d10' },
      { label: 'd12', expr: '1d12' },
    ],
  },
  custom: {
    name: 'Sistema próprio',
    blurb: 'Você monta a ficha do zero, no editor de fichas.',
    quick: [
      { label: 'd20', expr: '1d20' },
      { label: 'd4', expr: '1d4' },
      { label: 'd6', expr: '1d6' },
      { label: 'd8', expr: '1d8' },
      { label: 'd10', expr: '1d10' },
      { label: 'd12', expr: '1d12' },
      { label: 'd100', expr: '1d100' },
    ],
  },
} as const satisfies Record<string, { name: string; blurb: string; quick: readonly QuickRoll[] }>

export type TableSystem = keyof typeof TABLE_SYSTEMS
export const TABLE_SYSTEM_IDS = Object.keys(TABLE_SYSTEMS) as TableSystem[]
export const tableSystemSchema = z.enum(TABLE_SYSTEM_IDS as [TableSystem, ...TableSystem[]])
/** The first system is the mesa's main one (its quick rolls). */
export const tableSystemsSchema = z
  .array(tableSystemSchema)
  .min(1, 'Escolha pelo menos um sistema')
  .max(TABLE_SYSTEM_IDS.length)
  .refine((list) => new Set(list).size === list.length, 'Sistema repetido')

/**
 * A mesa's stored systems as they are today: systems Tavernly no longer offers
 * (mesas made before) count as the group's own system.
 */
export function normalizeSystems(stored: readonly string[]): TableSystem[] {
  const out: TableSystem[] = []
  for (const s of stored) {
    const id: TableSystem = s in TABLE_SYSTEMS ? (s as TableSystem) : 'custom'
    if (!out.includes(id)) out.push(id)
  }
  return out.length ? out : ['custom']
}

export const TABLE_TAGS = ['mestre', 'jogador', 'espectador'] as const
export const tableTagSchema = z.enum(TABLE_TAGS)
export type TableTag = z.infer<typeof tableTagSchema>
export const TAG_LABEL: Record<TableTag, string> = {
  mestre: 'Mestre',
  jogador: 'Jogador',
  espectador: 'Espectador',
}

const codePoints = (v: string) => Array.from(v).length
const TABLE_NAME_PATTERN = /^[\p{L}\p{M}\p{N}_'’.,!?:-]+(?: [\p{L}\p{M}\p{N}_'’.,!?:-]+)*$/u

export const tableNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome à mesa')
  .refine((v) => codePoints(v) <= TABLE_NAME_MAX, `Máximo de ${TABLE_NAME_MAX} caracteres`)
  .refine((v) => TABLE_NAME_PATTERN.test(v), 'Use letras, números e pontuação simples')

export const tableCreateSchema = z.object({ name: tableNameSchema, systems: tableSystemsSchema })
export type TableCreate = z.infer<typeof tableCreateSchema>

/** Seats around a mesa for Jogadores (the Mestre sits at the head). */
export const TABLE_SEATS_MAX = 20
export const MESTRE_LABEL_MAX = 24
export const DEFAULT_MESTRE_LABEL = 'Mestre'
/** The plate under a Jogador's portrait until they have a character at the mesa. */
export const DEFAULT_PLAYER_LABEL = 'Player'

export const mestreLabelSchema = z
  .string()
  .trim()
  .min(1, 'Escreva um nome para a placa')
  .max(MESTRE_LABEL_MAX)

export const tableUpdateSchema = z
  .object({
    name: tableNameSchema,
    systems: tableSystemsSchema,
    mestreLabel: mestreLabelSchema,
  })
  .partial()
export type TableUpdate = z.infer<typeof tableUpdateSchema>

export const tableMemberUpdateSchema = z
  .object({
    tag: tableTagSchema,
    admin: z.boolean(),
  })
  .partial()
  .refine((v) => v.tag !== undefined || v.admin !== undefined, 'Nada para mudar')

/**
 * The Jogadores top to bottom in the column of cameras, as the Mestre dragged
 * them: every Jogador of the mesa, once.
 */
export const tableSeatOrderSchema = z.object({
  order: z
    .array(z.string().uuid())
    .min(1)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length, 'Jogador repetido'),
})

export const rollRequestSchema = z.object({
  expr: z
    .string()
    .trim()
    .max(DICE_EXPR_MAX)
    .superRefine((v, ctx) => {
      const problem = diceProblem(v)
      if (problem) ctx.addIssue({ code: 'custom', message: `${problem}.` })
    }),
  label: z.string().trim().max(80).optional(),
  /** Who sees the result: everyone, the roller and the Mestre, or the roller alone. */
  mode: z.enum(['public', 'gm', 'self']).optional(),
  /** How apps up to 0.47 ask for a Mestre's `self` roll. */
  secret: z.boolean().default(false),
})
export type RollMode = NonNullable<z.infer<typeof rollRequestSchema>['mode']>

export const diceColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, 'Cor inválida')

/** What a person chooses for themselves at a mesa. */
export const tableMeSchema = z
  .object({
    /** The color of their dice (null: the usual one). */
    diceColor: diceColorSchema.nullable(),
    /** The character they play and speak as; null (the Mestre only): as themselves. */
    characterId: z.string().uuid().nullable(),
  })
  .partial()
  .refine((v) => v.diceColor !== undefined || v.characterId !== undefined, 'Nada para mudar')
export type TableMeUpdate = z.infer<typeof tableMeSchema>

export const tableNoteSchema = z.object({
  to: z.array(z.string().uuid()).min(1).max(20),
  text: z
    .string()
    .trim()
    .min(1, 'Escreva o bilhete')
    .refine((v) => codePoints(v) <= TABLE_NOTE_MAX, `Máximo de ${TABLE_NOTE_MAX} caracteres`),
})

export const tableScheduleSchema = z.object({
  /** ISO date-time of the next session. */
  at: z.string().datetime({ offset: true }),
  note: z.string().trim().max(TABLE_SESSION_NOTE_MAX).default(''),
})

export const rsvpSchema = z.object({ answer: z.enum(['yes', 'no']) })

// ── Permissions (pure, shared by the server and the app) ─────────────────────

export interface TableSeat {
  userId: string
  tag: TableTag
  admin: boolean
}

/** Changes tags, Admin and the mesa's settings. */
export const canAdminTable = (me: TableSeat | null) => !!me?.admin
/** Schedules sessions and runs the mesa (the map, characters). */
export const canRunTable = (me: TableSeat | null) => !!me && (me.tag === 'mestre' || me.admin)
/** Drags the Jogadores' portraits to change their order in the column. */
export const canSeatPlayers = canRunTable
/** Rolls with `secret` (apps up to 0.47); with `mode`, whoever rolls may roll privately. */
export const canRollSecret = (me: TableSeat | null) => me?.tag === 'mestre'
/** Rolls at all (spectators watch). */
export const canRoll = (me: TableSeat | null) => !!me && me.tag !== 'espectador'
/** Speaks and shows camera or screen in the mesa's call. */
export const canPublish = (me: TableSeat | null) => !!me && me.tag !== 'espectador'

/**
 * Who a note (whisper at the mesa) may go to: a Mestre writes to anyone at the
 * mesa; a Jogador only to Mestres (to answer); a spectator writes none.
 */
export function canSendNote(me: TableSeat | null, to: TableSeat[]): boolean {
  if (!me || me.tag === 'espectador' || !to.length) return false
  if (to.some((t) => t.userId === me.userId)) return false
  if (me.tag === 'mestre') return true
  return to.every((t) => t.tag === 'mestre')
}

// ── API shapes ────────────────────────────────────────────────────────────────

export interface TableMember {
  userId: string
  nickname: string
  avatarUrl: string | null
  status: ProfileStatus
  tag: TableTag
  admin: boolean
  /** Place at the mesa (Jogadores only), fixed across sessions. */
  seat: number | null
  /**
   * A Jogador's character in play: on their portrait and in the chat. For the
   * Mestre, the character they speak as, told only to the Mestre.
   */
  characterId: string | null
  characterName: string | null
  characterPortraitUrl: string | null
  /** The color of their dice, `#rrggbb` (null: the usual one). */
  diceColor: string | null
}

export interface TableSession {
  /** Next scheduled session (ISO), its note, and who answered. */
  next: { at: string; note: string; going: string[]; notGoing: string[] } | null
}

export interface TableDetail {
  channelId: string
  portalId: string
  name: string
  systems: TableSystem[]
  /** The plate under the Mestre's portrait ("Mestre" unless changed). */
  mestreLabel: string
  session: TableSession
  members: TableMember[]
  /** The caller's seat (null: not at the mesa yet). */
  me: TableSeat | null
}

/** Summary of a mesa in the Portal's channel list. */
export interface TableSummary {
  systems: TableSystem[]
  nextSessionAt: string | null
  going: number
}

export interface TableNote {
  id: string
  channelId: string
  from: { id: string; nickname: string; avatarUrl: string | null }
  to: string[]
  text: string
  createdAt: string
}

export interface NotesResponse {
  notes: TableNote[]
}

/** `POST /api/tables/<id>/roll` */
export interface RollResponse {
  expr: string
  label?: string
  /** The whole result, whoever else sees it. */
  result: RollResult
  secret: boolean
  /** The roll as the roller sees it in the chat. */
  envelope?: ChatEnvelope & { seq: number }
}

/** LiveKit participant attribute with the person's tag at the mesa. */
export const TABLE_TAG_ATTR = 'share.tag'

// ── Isolation: the Mestre mutes Jogadores for the rest of the mesa ───────────

/**
 * LiveKit attribute of the Mestre's own participant: the Jogadores the Mestre
 * muted, comma-separated user ids. Trusted only on the Mestre's participant
 * (everyone can rewrite their own attributes).
 */
export const TABLE_ISOLATED_ATTR = 'share.isolated'
/** More than any mesa seats; keeps the attribute small. */
export const TABLE_ISOLATED_MAX = 50

const ISOLATED_ID_RE = /^[\w-]{1,64}$/

/** The muted Jogadores in the attribute; anything malformed is left out. */
export function parseIsolated(value: string | undefined | null): string[] {
  if (!value) return []
  const ids = value.split(',').filter((id) => ISOLATED_ID_RE.test(id))
  return [...new Set(ids)].slice(0, TABLE_ISOLATED_MAX)
}

export function formatIsolated(ids: Iterable<string>): string {
  return parseIsolated([...ids].join(','))
    .sort()
    .join(',')
}

/** Mutes Jogadores for the rest of the mesa (only the Mestre, not an Admin). */
export const canIsolate = (me: TableSeat | null) => me?.tag === 'mestre'

/**
 * Whether two people at the mesa hear each other: the muted Jogadores hear only
 * one another, everyone else (the Mestre too) hears only those not muted.
 */
export const sameVoiceGroup = (a: string, b: string, isolated: ReadonlySet<string>) =>
  isolated.has(a) === isolated.has(b)
