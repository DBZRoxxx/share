import type { ErrorResponse } from '@share/shared'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '@/db'
import { channels, dmThreads, type ChannelRow, type PortalRow, type UserRow } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { jsonResponse } from '@/lib/http'
import { pairFacts } from '@/lib/social/store'
import type { Membership } from './permissions'
import { loadPortal } from './store'

const uuid = z.string().uuid()

export interface PortalContext {
  db: Db
  user: UserRow
  portal: PortalRow
  membership: Membership | null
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
  const { portal, membership } = found
  if (!allow(membership, portal)) {
    return membership && !membership.pending ? forbidden(cors) : notFound(cors)
  }
  return { db: me.db, user: me.user, portal, membership }
}

export type ChannelContext =
  | (PortalContext & { kind: 'portal'; channel: ChannelRow })
  /** A Sussurro: `other` is the other person in it. */
  | { kind: 'dm'; db: Db; user: UserRow; channel: ChannelRow; other: string }

/**
 * The signed-in caller and a channel they may use. A Portal channel goes
 * through `allow` like {@link requirePortal}; a Sussurro (only with
 * `opts.dm`) is for its two people, and not across a block.
 */
export async function requireChannel(
  request: Request,
  channelId: string,
  cors: Record<string, string>,
  allow: (membership: Membership | null, portal: PortalRow) => boolean,
  opts: { dm?: boolean } = {},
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

  const found = await loadPortal(me.db, channel.portalId, me.user.id)
  if (!found || !allow(found.membership, found.portal)) {
    return found?.membership && !found.membership.pending ? forbidden(cors) : missing()
  }
  return {
    kind: 'portal',
    db: me.db,
    user: me.user,
    portal: found.portal,
    membership: found.membership,
    channel,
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
