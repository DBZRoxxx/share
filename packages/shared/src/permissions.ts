import { z } from 'zod'

/**
 * Classes: a Portal's roles, Discord-style. Each Class grants permission bits;
 * a member has the bits of @todos plus those of every Class they hold. Channels
 * can override the channel bits per Class or per member (allow / deny). Pure
 * rules, shared by the web API (which enforces them) and the desktop app (which hides what the
 * person cannot do).
 */

export const P = {
  ADMINISTRATOR: 1 << 0,
  MANAGE_PORTAL: 1 << 1,
  MANAGE_CHANNELS: 1 << 2,
  MANAGE_CLASSES: 1 << 3,
  CREATE_INVITES: 1 << 4,
  MANAGE_INVITES: 1 << 5,
  APPROVE_MEMBERS: 1 << 6,
  KICK_MEMBERS: 1 << 7,
  VIEW_CHANNELS: 1 << 8,
  SEND_MESSAGES: 1 << 9,
  ATTACH_FILES: 1 << 10,
  MENTION_HERE: 1 << 11,
  CONNECT: 1 << 12,
  SPEAK: 1 << 13,
  CREATE_TABLES: 1 << 14,
  UPLOAD_SOUNDS: 1 << 15,
  UPLOAD_ASSETS: 1 << 16,
  MANAGE_MEDIA: 1 << 17,
  MOVE_MEMBERS: 1 << 18,
  BAN_MEMBERS: 1 << 19,
} as const
export type PermissionKey = keyof typeof P

export const ALL_PERMISSIONS = (1 << 20) - 1

/** Bits a channel can override. */
export const CHANNEL_PERMISSIONS =
  P.VIEW_CHANNELS | P.SEND_MESSAGES | P.ATTACH_FILES | P.MENTION_HERE | P.CONNECT | P.SPEAK

/** What @todos gets in a new Portal (and in Portais that existed before Classes). */
export const DEFAULT_EVERYONE =
  P.VIEW_CHANNELS |
  P.SEND_MESSAGES |
  P.ATTACH_FILES |
  P.MENTION_HERE |
  P.CONNECT |
  P.SPEAK |
  P.CREATE_TABLES |
  P.UPLOAD_SOUNDS |
  P.UPLOAD_ASSETS

export const PORTAL_CLASSES_MAX = 50
export const CLASS_NAME_MAX = 32
/** Name shown for the default Class (everyone in the Portal). */
export const EVERYONE_NAME = '@todos'

export type ChannelPermKind = 'text' | 'voice' | 'table'

export interface PermissionInfo {
  key: PermissionKey
  bit: number
  group: string
  label: string
  description: string
  /** Channels can override it; `kinds` are the channels it matters in. */
  kinds?: ChannelPermKind[]
}

export const PERMISSION_GROUPS = [
  'Gerais do Portal',
  'Membros',
  'Canais de texto',
  'Canais de voz',
  'Mesas, sons e recursos',
  'Avançadas',
] as const

export const PERMISSION_INFO: PermissionInfo[] = [
  {
    key: 'VIEW_CHANNELS',
    bit: P.VIEW_CHANNELS,
    group: 'Gerais do Portal',
    label: 'Ver canais',
    description: 'Permite que os membros vejam os canais (exceto canais privados).',
    kinds: ['text', 'voice', 'table'],
  },
  {
    key: 'MANAGE_CHANNELS',
    bit: P.MANAGE_CHANNELS,
    group: 'Gerais do Portal',
    label: 'Gerenciar canais',
    description:
      'Permite criar, editar, reordenar e apagar canais e mesas, e mudar as permissões de cada canal.',
  },
  {
    key: 'MANAGE_CLASSES',
    bit: P.MANAGE_CLASSES,
    group: 'Gerais do Portal',
    label: 'Gerenciar classes',
    description:
      'Permite criar classes e editar, atribuir ou apagar as classes abaixo da classe mais alta do membro.',
  },
  {
    key: 'MANAGE_PORTAL',
    bit: P.MANAGE_PORTAL,
    group: 'Gerais do Portal',
    label: 'Gerenciar Portal',
    description: 'Permite mudar o nome, a descrição, o ícone e o modo de entrada do Portal.',
  },
  {
    key: 'CREATE_INVITES',
    bit: P.CREATE_INVITES,
    group: 'Membros',
    label: 'Criar convites',
    description: 'Permite convidar pessoas para o Portal.',
  },
  {
    key: 'MANAGE_INVITES',
    bit: P.MANAGE_INVITES,
    group: 'Membros',
    label: 'Gerenciar convites',
    description: 'Permite ver e revogar os convites de todos, não só os próprios.',
  },
  {
    key: 'APPROVE_MEMBERS',
    bit: P.APPROVE_MEMBERS,
    group: 'Membros',
    label: 'Aprovar entradas',
    description: 'Permite aceitar ou recusar quem pediu para entrar no Portal.',
  },
  {
    key: 'KICK_MEMBERS',
    bit: P.KICK_MEMBERS,
    group: 'Membros',
    label: 'Expulsar membros',
    description:
      'Permite remover do Portal membros com classes abaixo da classe mais alta do membro.',
  },
  {
    key: 'BAN_MEMBERS',
    bit: P.BAN_MEMBERS,
    group: 'Membros',
    label: 'Banir membros',
    description:
      'Permite remover do Portal membros com classes abaixo da classe mais alta do membro e impedir que voltem, e desfazer banimentos.',
  },
  {
    key: 'MOVE_MEMBERS',
    bit: P.MOVE_MEMBERS,
    group: 'Membros',
    label: 'Mover membros',
    description: 'Permite arrastar pessoas entre os canais de voz e desconectá-las da voz.',
  },
  {
    key: 'SEND_MESSAGES',
    bit: P.SEND_MESSAGES,
    group: 'Canais de texto',
    label: 'Enviar mensagens',
    description: 'Permite enviar mensagens, GIFs e rolagens nos canais de texto.',
    kinds: ['text', 'table'],
  },
  {
    key: 'ATTACH_FILES',
    bit: P.ATTACH_FILES,
    group: 'Canais de texto',
    label: 'Anexar arquivos',
    description: 'Permite enviar arquivos e imagens nas mensagens.',
    kinds: ['text', 'table'],
  },
  {
    key: 'MENTION_HERE',
    bit: P.MENTION_HERE,
    group: 'Canais de texto',
    label: 'Mencionar @here',
    description: 'Permite usar @here para notificar todo mundo que pode ver o canal.',
    kinds: ['text', 'table'],
  },
  {
    key: 'CONNECT',
    bit: P.CONNECT,
    group: 'Canais de voz',
    label: 'Conectar',
    description: 'Permite entrar nos canais de voz e nas mesas.',
    kinds: ['voice', 'table'],
  },
  {
    key: 'SPEAK',
    bit: P.SPEAK,
    group: 'Canais de voz',
    label: 'Falar',
    description:
      'Permite falar e mostrar câmera ou tela nos canais de voz. Sem ela, o membro só escuta.',
    kinds: ['voice', 'table'],
  },
  {
    key: 'CREATE_TABLES',
    bit: P.CREATE_TABLES,
    group: 'Mesas, sons e recursos',
    label: 'Criar mesas',
    description: 'Permite criar mesas novas no Portal.',
  },
  {
    key: 'UPLOAD_SOUNDS',
    bit: P.UPLOAD_SOUNDS,
    group: 'Mesas, sons e recursos',
    label: 'Enviar sons',
    description: 'Permite adicionar sons ao painel de sons do Portal.',
  },
  {
    key: 'UPLOAD_ASSETS',
    bit: P.UPLOAD_ASSETS,
    group: 'Mesas, sons e recursos',
    label: 'Enviar recursos',
    description: 'Permite enviar imagens e mapas para a biblioteca de recursos das mesas.',
  },
  {
    key: 'MANAGE_MEDIA',
    bit: P.MANAGE_MEDIA,
    group: 'Mesas, sons e recursos',
    label: 'Gerenciar sons e recursos',
    description:
      'Permite editar ou apagar sons, recursos e modelos de ficha enviados por outras pessoas.',
  },
  {
    key: 'ADMINISTRATOR',
    bit: P.ADMINISTRATOR,
    group: 'Avançadas',
    label: 'Administrador',
    description:
      'Membros com esta permissão têm todas as permissões e ignoram as permissões dos canais. Conceda com cuidado.',
  },
]

export const has = (perms: number, bit: number): boolean => (perms & bit) === bit

// ── Data shapes ──────────────────────────────────────────────────────────────

export interface PortalClass {
  id: string
  name: string
  /** `#rrggbb`, or null for no color. */
  color: string | null
  /** 0 is the top; the default Class (@todos) is always below every other. */
  position: number
  permissions: number
  /** Members with it show in their own group in the member list. */
  hoist: boolean
  /** @todos: everyone in the Portal has it; its id is the Portal's id. */
  isDefault: boolean
}

export interface ChannelOverride {
  classId: string
  allow: number
  deny: number
}

/** Like a Class's override, for one member: it wins over their Classes'. */
export interface MemberOverride {
  userId: string
  allow: number
  deny: number
}

/** Everything a channel overrides. */
export interface ChannelOverrides {
  classes: ChannelOverride[]
  members: MemberOverride[]
}

export const NO_OVERRIDES: ChannelOverrides = { classes: [], members: [] }

export const classColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida')
  .transform((v) => v.toLowerCase())

const codePoints = (v: string) => Array.from(v).length

export const classNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome à classe')
  .refine((v) => codePoints(v) <= CLASS_NAME_MAX, `Máximo de ${CLASS_NAME_MAX} caracteres`)
  .refine((v) => !v.startsWith('@'), 'O nome não pode começar com @')

export const permissionsSchema = z.number().int().min(0).max(ALL_PERMISSIONS)

export const classCreateSchema = z.object({
  name: classNameSchema,
  color: classColorSchema.nullable().default(null),
  hoist: z.boolean().default(false),
  permissions: permissionsSchema.default(0),
})
export type ClassCreate = z.input<typeof classCreateSchema>

export const classUpdateSchema = z
  .object({
    name: classNameSchema,
    color: classColorSchema.nullable(),
    hoist: z.boolean(),
    permissions: permissionsSchema,
  })
  .partial()
export type ClassUpdate = z.input<typeof classUpdateSchema>

export const classOrderSchema = z.object({
  ids: z.array(z.string().uuid()).max(PORTAL_CLASSES_MAX),
})

export const memberClassesSchema = z.object({
  add: z.array(z.string().uuid()).max(PORTAL_CLASSES_MAX).default([]),
  remove: z.array(z.string().uuid()).max(PORTAL_CLASSES_MAX).default([]),
})
export type MemberClassesEdit = z.input<typeof memberClassesSchema>

const channelBits = z.number().int().min(0).max(CHANNEL_PERMISSIONS)
export const overrideSchema = z
  .object({ allow: channelBits, deny: channelBits })
  .refine((o) => (o.allow & ~CHANNEL_PERMISSIONS) === 0 && (o.deny & ~CHANNEL_PERMISSIONS) === 0, {
    message: 'Permissão que não vale para canais',
  })
  .refine((o) => (o.allow & o.deny) === 0, { message: 'Permitir e negar ao mesmo tempo' })
export type OverrideUpdate = z.infer<typeof overrideSchema>

/** `GET /api/channels/<id>/overrides` */
export interface OverridesResponse {
  overrides: ChannelOverride[]
  /** Missing from older servers. */
  members?: MemberOverride[]
}

// ── Computing permissions ────────────────────────────────────────────────────

/** A member's bits in the Portal, before channel overrides. */
export function basePermissions(input: {
  owner: boolean
  everyone: number
  memberClasses: { permissions: number }[]
}): number {
  if (input.owner) return ALL_PERMISSIONS
  let p = input.everyone
  for (const c of input.memberClasses) p |= c.permissions
  return has(p, P.ADMINISTRATOR) ? ALL_PERMISSIONS : p
}

/** Without seeing a channel nothing else in it counts, and so on. */
function implied(p: number): number {
  if (!has(p, P.VIEW_CHANNELS)) p &= ~CHANNEL_PERMISSIONS
  if (!has(p, P.SEND_MESSAGES)) p &= ~(P.ATTACH_FILES | P.MENTION_HERE)
  if (!has(p, P.CONNECT)) p &= ~P.SPEAK
  return p
}

/**
 * A member's bits in one channel: @todos' override first, then the union of the
 * overrides of the member's Classes (allow wins over deny between Classes),
 * then the member's own.
 */
export function channelPermissions(
  base: number,
  input: {
    defaultClassId: string
    memberClassIds: readonly string[]
    overrides: readonly ChannelOverride[]
    /** The override for this very member, if there is one. */
    own?: Pick<MemberOverride, 'allow' | 'deny'>
  },
): number {
  if (has(base, P.ADMINISTRATOR)) return ALL_PERMISSIONS
  let p = base
  const everyone = input.overrides.find((o) => o.classId === input.defaultClassId)
  if (everyone) p = (p & ~everyone.deny) | everyone.allow
  let allow = 0
  let deny = 0
  for (const o of input.overrides) {
    if (o.classId === input.defaultClassId || !input.memberClassIds.includes(o.classId)) continue
    allow |= o.allow
    deny |= o.deny
  }
  p = (p & ~deny) | allow
  if (input.own) p = (p & ~input.own.deny) | input.own.allow
  return implied(p)
}

/** True when every active member sees the channel (its messages can go to the whole Portal). */
export function isOpenChannel(
  everyone: number,
  defaultClassId: string,
  overrides: ChannelOverrides,
): boolean {
  const denied = [...overrides.classes, ...overrides.members].some((o) =>
    has(o.deny, P.VIEW_CHANNELS),
  )
  return !denied && !isPrivateChannel(everyone, defaultClassId, overrides)
}

/** True when @todos does not see the channel: only the Classes and members let in do. */
export function isPrivateChannel(
  everyone: number,
  defaultClassId: string,
  overrides: Pick<ChannelOverrides, 'classes'>,
): boolean {
  return !has(
    channelPermissions(everyone, {
      defaultClassId,
      memberClassIds: [],
      overrides: overrides.classes,
    }),
    P.VIEW_CHANNELS,
  )
}

// ── Hierarchy ────────────────────────────────────────────────────────────────

/** The owner is -1; otherwise their top Class's position, or Infinity without Classes. */
export function rankOf(
  owner: boolean,
  memberClassIds: readonly string[],
  classes: readonly Pick<PortalClass, 'id' | 'position' | 'isDefault'>[],
): number {
  if (owner) return -1
  let rank = Infinity
  for (const c of classes) {
    if (!c.isDefault && memberClassIds.includes(c.id)) rank = Math.min(rank, c.position)
  }
  return rank
}

export interface Actor {
  owner: boolean
  permissions: number
  rank: number
}

/** Edits, assigns or deletes a Class: only those below the actor's top Class. */
export function canManageClass(actor: Actor, cls: Pick<PortalClass, 'position' | 'isDefault'>) {
  if (actor.owner) return true
  if (!has(actor.permissions, P.MANAGE_CLASSES)) return false
  return cls.isDefault || cls.position > actor.rank
}

/** Nobody hands out (or takes away) a permission they do not have. */
export const canGrant = (actorPermissions: number, before: number, after: number) =>
  ((before ^ after) & ~actorPermissions) === 0

type Target = { userId: string; owner: boolean; rank: number }

/** Acts on someone else: with the permission, and only below the actor's top Class. */
const actsOn = (bit: number) => (actor: Actor & { userId: string }, target: Target) => {
  if (target.owner || target.userId === actor.userId) return false
  if (actor.owner) return true
  return has(actor.permissions, bit) && target.rank > actor.rank
}

/** Removes someone from the Portal. */
export const canKick = actsOn(P.KICK_MEMBERS)
/** Removes someone and keeps them from coming back. */
export const canBan = actsOn(P.BAN_MEMBERS)

/** Sets a member's own permissions in a channel: their own, or someone's below the actor. */
export function canOverrideMember(actor: Actor & { userId: string }, target: Target) {
  return target.userId === actor.userId || actsOn(P.MANAGE_CHANNELS)(actor, target)
}

/**
 * A new order of the (non-default) Classes: the same ids, and nothing at or
 * above the actor's top Class moves (the owner moves anything).
 */
export function validClassReorder(
  current: readonly Pick<PortalClass, 'id' | 'position'>[],
  ids: readonly string[],
  actor: Pick<Actor, 'owner' | 'rank'>,
): boolean {
  const sorted = [...current].sort((a, b) => a.position - b.position)
  if (ids.length !== sorted.length || new Set(ids).size !== ids.length) return false
  const known = new Set(sorted.map((c) => c.id))
  if (!ids.every((id) => known.has(id))) return false
  if (actor.owner) return true
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i]!
    if (c.position > actor.rank) break
    if (ids[i] !== c.id) return false
  }
  return true
}

// ── Display ──────────────────────────────────────────────────────────────────

/** Top first, @todos last. */
export function sortClasses<T extends Pick<PortalClass, 'position' | 'isDefault' | 'name'>>(
  classes: readonly T[],
): T[] {
  return [...classes].sort(
    (a, b) =>
      Number(a.isDefault) - Number(b.isDefault) ||
      a.position - b.position ||
      a.name.localeCompare(b.name),
  )
}

function topWhere(
  classIds: readonly string[],
  classes: readonly PortalClass[],
  ok: (c: PortalClass) => boolean,
): PortalClass | null {
  let best: PortalClass | null = null
  for (const c of classes) {
    if (c.isDefault || !classIds.includes(c.id) || !ok(c)) continue
    if (!best || c.position < best.position) best = c
  }
  return best
}

/** The color of the member's top Class that has one. */
export const nameColor = (classIds: readonly string[], classes: readonly PortalClass[]) =>
  topWhere(classIds, classes, (c) => !!c.color)?.color ?? null

/** The member list group: the member's top Class shown separately. */
export const hoistGroup = (classIds: readonly string[], classes: readonly PortalClass[]) =>
  topWhere(classIds, classes, (c) => c.hoist)
