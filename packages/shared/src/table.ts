import { z } from 'zod'
import { FOUNDRY_URL_MAX, parseFoundryUrl, type FoundryAddress } from './foundry'
import { DICE_EXPR_MAX, parseDice } from './dice'
import type { ProfileStatus } from './profile'
import type { RollResult } from './chat-protocol'

/**
 * Mesas: where a Portal plays. A mesa is a channel of kind `table` with its
 * own members, each with a tag (Mestre, Jogador, Espectador) and maybe Admin,
 * valid only at that mesa.
 */

export const TABLE_NAME_MAX = 40
export const TABLE_NOTE_MAX = 500
export const SCENE_CAPTION_MAX = 80
export const TABLE_SESSION_NOTE_MAX = 120

export interface QuickRoll {
  label: string
  expr: string
}

/** The systems a mesa can be created with. Sheets per system come in a later phase. */
export const TABLE_SYSTEMS = {
  'ordem-paranormal': {
    name: 'Ordem Paranormal',
    quick: [
      { label: 'Teste (1 dado)', expr: '1d20' },
      { label: 'Teste (2 dados)', expr: '2d20kh1' },
      { label: 'Teste (3 dados)', expr: '3d20kh1' },
      { label: 'Desvantagem', expr: '2d20kl1' },
      { label: 'Dano 1d6', expr: '1d6' },
      { label: 'Dano 1d8', expr: '1d8' },
    ],
  },
  dnd5e: {
    name: 'D&D 5e (SRD)',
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
  tormenta20: {
    name: 'Tormenta20',
    quick: [
      { label: 'Teste', expr: '1d20' },
      { label: 'd6', expr: '1d6' },
      { label: 'd8', expr: '1d8' },
      { label: 'd10', expr: '1d10' },
      { label: 'd12', expr: '1d12' },
    ],
  },
  coc7: {
    name: 'Call of Cthulhu 7e',
    quick: [
      { label: 'Teste (d100)', expr: '1d100' },
      { label: 'Bônus', expr: '2d100kl1' },
      { label: 'Penalidade', expr: '2d100kh1' },
      { label: 'Sanidade 1d6', expr: '1d6' },
      { label: 'd4', expr: '1d4' },
      { label: 'd8', expr: '1d8' },
    ],
  },
  pf2e: {
    name: 'Pathfinder 2e',
    quick: [
      { label: 'd20', expr: '1d20' },
      { label: 'd4', expr: '1d4' },
      { label: 'd6', expr: '1d6' },
      { label: 'd8', expr: '1d8' },
      { label: 'd10', expr: '1d10' },
      { label: 'd12', expr: '1d12' },
    ],
  },
} as const satisfies Record<string, { name: string; quick: readonly QuickRoll[] }>

export type TableSystem = keyof typeof TABLE_SYSTEMS
export const TABLE_SYSTEM_IDS = Object.keys(TABLE_SYSTEMS) as TableSystem[]
export const tableSystemSchema = z.enum(TABLE_SYSTEM_IDS as [TableSystem, ...TableSystem[]])
/** The first system is the mesa's main one (its quick rolls). */
export const tableSystemsSchema = z
  .array(tableSystemSchema)
  .min(1, 'Escolha pelo menos um sistema')
  .max(TABLE_SYSTEM_IDS.length)
  .refine((list) => new Set(list).size === list.length, 'Sistema repetido')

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
    sceneCaption: z.string().trim().max(SCENE_CAPTION_MAX),
    sceneUrl: z.null(),
    mestreLabel: mestreLabelSchema,
    /** The Foundry VTT server of the mesa (null removes it). */
    foundryUrl: z
      .string()
      .max(FOUNDRY_URL_MAX)
      .nullable()
      .superRefine((v, ctx) => {
        const parsed = v === null ? null : parseFoundryUrl(v)
        if (parsed && 'error' in parsed) ctx.addIssue({ code: 'custom', message: parsed.error })
      })
      .transform((v) => {
        if (v === null) return null
        const parsed = parseFoundryUrl(v)
        return 'error' in parsed ? null : parsed.url
      }),
  })
  .partial()
export type TableUpdate = z.infer<typeof tableUpdateSchema>

export const tableMemberUpdateSchema = z
  .object({
    tag: tableTagSchema,
    admin: z.boolean(),
    /** Moves a Jogador to another place at the mesa (swapping with whoever sits there). */
    seat: z
      .number()
      .int()
      .min(0)
      .max(TABLE_SEATS_MAX - 1),
  })
  .partial()
  .refine(
    (v) => v.tag !== undefined || v.admin !== undefined || v.seat !== undefined,
    'Nada para mudar',
  )

/** Where a Jogador's seat is: alternating sides, front to back (0 left, 1 right, 2 left…). */
export function seatPlace(seat: number): { side: 'left' | 'right'; row: number } {
  return { side: seat % 2 === 0 ? 'left' : 'right', row: Math.floor(seat / 2) }
}

export const rollRequestSchema = z.object({
  expr: z
    .string()
    .trim()
    .max(DICE_EXPR_MAX)
    .refine((v) => parseDice(v) !== null, 'Expressão de dados inválida (ex.: 1d20+5)'),
  label: z.string().trim().max(80).optional(),
  secret: z.boolean().default(false),
})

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
export const sessionActionSchema = z.object({ action: z.enum(['start', 'end']) })

// ── Permissions (pure, shared by the server and the app) ─────────────────────

export interface TableSeat {
  userId: string
  tag: TableTag
  admin: boolean
}

/** Changes tags, Admin and the mesa's settings. */
export const canAdminTable = (me: TableSeat | null) => !!me?.admin
/** Starts and ends sessions, schedules them, changes the scene. */
export const canRunTable = (me: TableSeat | null) => !!me && (me.tag === 'mestre' || me.admin)
/** Rolls hidden from the players. */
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
  /** Their character at this mesa (latest changed), shown on their portrait. */
  characterName: string | null
}

export interface TableSession {
  number: number
  /** Running session started at (ISO); null between sessions. */
  startedAt: string | null
  /** Next scheduled session (ISO), its note, and who answered. */
  next: { at: string; note: string; going: string[]; notGoing: string[] } | null
}

export interface TableDetail {
  channelId: string
  portalId: string
  name: string
  systems: TableSystem[]
  scene: { url: string | null; caption: string }
  /** The Foundry VTT server everyone at the mesa opens (null: the mesa does not use Foundry). */
  foundry: FoundryAddress | null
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
  sessionLive: boolean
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
  /** Hidden rolls: the result, only in this response and to the other Mestres. */
  result: RollResult
  secret: boolean
}

/** LiveKit participant attribute with the person's tag at the mesa. */
export const TABLE_TAG_ATTR = 'share.tag'
