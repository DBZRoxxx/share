import type { ErrorResponse } from '@share/shared'
import { has, NO_OVERRIDES, P, type ChannelOverrides } from '@share/shared/permissions'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db'
import { channels, dmThreads, type ChannelRow, type PortalRow, type UserRow } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { jsonResponse } from '@/lib/http'
import { pairFacts } from '@/lib/social/store'
import { channelPermsOf, overridesOf, type PortalAuthz } from './classes'
import type { Membership } from './permissions'
import { loadPortal } from './store'

const uuid = z.string().uuid()

export interface PortalContext {
  db: Db
  user: UserRow
  portal: PortalRow
  membership: Membership | null
  /** The Portal's Classes. */
  authz: PortalAuthz
}

const fail = (cors: Record<string, string>, status: number, body: ErrorResponse) =>
  jsonResponse<ErrorResponse>(body, { status, cors })

export const notFound = (cors: Record<string, string>) =>
  fail(cors, 404, { error: 'Portal não encontrado.', code: 'not_found' })
export const forbidden = (cors: Record<string, string>, error = 'Você não pode fazer isso.') =>
  fail(cors, 403, { error, code: 'forbidden' })

/**
 * The signed-in caller and the Portal, if `allow` lets them in. Someone outside
 * the Portal gets a 404, so ids of other groups' Portais reveal nothing.
 */
export async function requirePortal(
  request: Request,
  portalId: string,
  cors: Record<string, string>,
  allow: (membership: Membership | null, portal: PortalRow) => boolean,
): Promise<PortalContext | Response> {
  const me = await requireUser(request, cors)
  if (me instanceof Response) return me
  if (!uuid.safeParse(portalId).success) return notFound(cors)
  const found = await loadPortal(me.db, portalId, me.user.id)
  if (!found) return notFound(cors)
  const { portal, membership, authz } = found
  if (!allow(membership, portal)) {
    return membership && !membership.pending ? forbidden(cors) : notFound(cors)
  }
  return { db: me.db, user: me.user, portal, membership, authz }
}

export type ChannelContext =
  | (PortalContext & {
      kind: 'portal'
      channel: ChannelRow
      /** The channel's overrides. */
      overrides: ChannelOverrides
      /** The caller's bits in the channel. */
      perms: number
    })
  /** A Sussurro: `other` is the other person in it. */
  | { kind: 'dm'; db: Db; user: UserRow; channel: ChannelRow; other: string }

/**
 * The signed-in caller and a channel they may use. A Portal channel is only
 * for those who see it (others get a 404, as if it did not exist), then goes
 * through `allow` like {@link requirePortal}, which also gets the caller's bits
 * in the channel; a Sussurro (only with `opts.dm`) is for its two people, and
 * not across a block.
 *
 * `opts.guest` is asked about a member who may not see or enter the channel:
 * true lets them in as someone moved there for one call.
 */
export async function requireChannel(
  request: Request,
  channelId: string,
  cors: Record<string, string>,
  allow: (membership: Membership | null, portal: PortalRow, perms: number) => boolean,
  opts: {
    dm?: boolean
    guest?: (channel: ChannelRow, userId: string) => Promise<boolean>
  } = {},
): Promise<ChannelContext | Response> {
  const me = await requireUser(request, cors)
  if (me instanceof Response) return me
  const missing = () => fail(cors, 404, { error: 'Canal não encontrado.', code: 'not_found' })
  if (!uuid.safeParse(channelId).success) return missing()
  const [channel] = await me.db.select().from(channels).where(eq(channels.id, channelId)).limit(1)
  if (!channel) return missing()

  if (channel.kind === 'dm' || !channel.portalId) {
    if (!opts.dm) return missing()
    const [thread] = await me.db
      .select({ userLow: dmThreads.userLow, userHigh: dmThreads.userHigh })
      .from(dmThreads)
      .where(eq(dmThreads.channelId, channel.id))
      .limit(1)
    if (!thread || (thread.userLow !== me.user.id && thread.userHigh !== me.user.id)) {
      return missing()
    }
    const other = thread.userLow === me.user.id ? thread.userHigh : thread.userLow
    const facts = await pairFacts(me.db, me.user.id, other)
    if (facts.iBlocked || facts.blockedMe) {
      return fail(cors, 403, { error: 'Não dá para falar com essa pessoa.', code: 'blocked' })
    }
    return { kind: 'dm', db: me.db, user: me.user, channel, other }
  }

  const [found, overrides] = await Promise.all([
    loadPortal(me.db, channel.portalId, me.user.id),
    overridesOf(me.db, [channel.id]).then((m) => m.get(channel.id) ?? NO_OVERRIDES),
  ])
  const membership = found?.membership
  if (!found || !membership || membership.pending) return missing()
  let perms = channelPermsOf(found.authz, membership, overrides)
  if (!has(perms, P.VIEW_CHANNELS | P.CONNECT) && (await opts.guest?.(channel, me.user.id))) {
    perms |= P.VIEW_CHANNELS | P.CONNECT | (membership.permissions & P.SPEAK)
  }
  if (!has(perms, P.VIEW_CHANNELS)) return missing()
  if (!allow(membership, found.portal, perms)) return forbidden(cors)
  return {
    kind: 'portal',
    db: me.db,
    user: me.user,
    portal: found.portal,
    membership,
    authz: found.authz,
    channel,
    overrides,
    perms,
  }
}

/** Reads and validates a JSON body; the error response when it does not fit. */
export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  cors: Record<string, string>,
): Promise<T | Response> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return fail(cors, 400, { error: 'JSON inválido' })
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    return fail(cors, 400, { error: parsed.error.issues[0]?.message ?? 'Requisição inválida' })
  }
  return parsed.data
}
