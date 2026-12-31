import type { ErrorResponse } from '@share/shared'
import {
  CHAT_ACTION_KINDS,
  chatPostSchema,
  isChatAction,
  type ChatEventsResponse,
  type ChatPostResponse,
} from '@share/shared/chat'
import { has, P } from '@share/shared/permissions'
import { del, list } from '@vercel/blob'
import { metaKey, planEvents } from '@/lib/chat-plan'
import { readBody, requireChannel } from '@/lib/portals/access'
import {
  appendChannelEvents,
  channelUploadPrefix,
  getChannelMeta,
  listChannelEvents,
} from '@/lib/portals/channel-db'
import { canView } from '@/lib/portals/permissions'
import { deliverMessages } from '@/lib/portals/deliver'
import { routeKit } from '@/lib/route-kit'
import { fillPrivateRolls } from '@/lib/tables/private-rolls'
import { speakerAt } from '@/lib/tables/speaker'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

const notText = () => kit.json<ErrorResponse>({ error: 'Este canal não tem mensagens.' }, 400)

/** Whether an event of a request is a message, not an action on one. */
const isMessage = (raw: unknown) =>
  !(CHAT_ACTION_KINDS as readonly unknown[]).includes((raw as { kind?: unknown } | null)?.kind)

/** Events after `?after=<seq>`, a page at a time. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  if (ctx.channel.kind === 'voice') return notText()
  const after = Number(new URL(request.url).searchParams.get('after') ?? 0)
  if (!Number.isSafeInteger(after) || after < 0) {
    return kit.json<ErrorResponse>({ error: 'Cursor inválido' }, 400)
  }
  const page = await listChannelEvents(ctx.db, ctx.channel.id, after)
  if (ctx.channel.kind === 'table') {
    page.events = await fillPrivateRolls(ctx.db, ctx.channel.id, ctx.user.id, page.events)
  }
  return kit.json<ChatEventsResponse>({
    ...page,
    now: Date.now(),
  })
}

/**
 * Stores a batch of chat events (same format and rules as the room chat) and
 * publishes the stored ones to whoever sees the channel. New messages need
 * Enviar mensagens (and Anexar arquivos for files); reacting and changing
 * one's own messages only need to see the channel.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  if (ctx.channel.kind === 'voice') return notText()
  const body = await readBody(request, chatPostSchema, kit.CORS)
  if (body instanceof Response) return body

  const channelId = ctx.channel.id
  const perms = ctx.kind === 'portal' ? ctx.perms : null
  const speaker =
    ctx.channel.kind === 'table' && body.events.some(isMessage)
      ? await speakerAt(ctx.db, channelId, ctx.user.id)
      : null
  const { planned, rejected } = await planEvents({
    speaker,
    caller: { roomId: channelId, identity: ctx.user.id, name: ctx.user.nickname },
    raw: body.events,
    getMeta: (fields) => getChannelMeta(ctx.db, channelId, fields),
    findUpload: async (fileId) => {
      const { blobs } = await list({ prefix: channelUploadPrefix(channelId, fileId), limit: 1 })
      return blobs[0]?.pathname ?? null
    },
    refuse: (event) => {
      if (perms === null || isChatAction(event)) return null
      if (!has(perms, P.SEND_MESSAGES)) return 'forbidden'
      if (event.kind === 'file' && !has(perms, P.ATTACH_FILES)) return 'forbidden'
      return null
    },
  })
  const stored = await appendChannelEvents(ctx.db, channelId, ctx.user.id, planned)
  // Mentions are recorded before this returns, so the author's next refresh counts them.
  await deliverMessages(ctx, stored).catch((error: unknown) =>
    console.warn('delivering messages failed', error),
  )

  // Deleting a message also deletes its attachment.
  const toDelete = planned.flatMap((e) => (e.deleteFileId ? [e.deleteFileId] : []))
  if (toDelete.length) {
    const paths = await getChannelMeta(ctx.db, channelId, toDelete.map(metaKey.path))
    const blobs = [...paths.values()]
    if (blobs.length) await del(blobs).catch((error) => console.warn('blob delete failed', error))
  }

  return kit.json<ChatPostResponse>({
    accepted: planned.map((e) => e.id),
    rejected,
    now: Date.now(),
  })
}
