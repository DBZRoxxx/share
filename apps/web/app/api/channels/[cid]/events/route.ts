import type { ErrorResponse } from '@share/shared'
import { chatPostSchema, type ChatEventsResponse, type ChatPostResponse } from '@share/shared/chat'
import { del, list } from '@vercel/blob'
import { metaKey, planEvents } from '@/lib/chat-plan'
import { readBody, requireChannel } from '@/lib/portals/access'
import {
  appendChannelEvents,
  channelUploadPrefix,
  getChannelMeta,
  listChannelEvents,
} from '@/lib/portals/channel-db'
import { recordMentions } from '@/lib/portals/mentions'
import { canView } from '@/lib/portals/permissions'
import { publishMessages } from '@/lib/portals/publish'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

const notText = () => kit.json<ErrorResponse>({ error: 'Este canal não tem mensagens.' }, 400)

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
  return kit.json<ChatEventsResponse>(await listChannelEvents(ctx.db, ctx.channel.id, after))
}

/**
 * Stores a batch of chat events (same format and rules as the room chat) and
 * publishes the stored ones to the Portal's realtime channel.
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
  const { planned, rejected } = await planEvents({
    caller: { roomId: channelId, identity: ctx.user.id, name: ctx.user.nickname },
    raw: body.events,
    getMeta: (fields) => getChannelMeta(ctx.db, channelId, fields),
    findUpload: async (fileId) => {
      const { blobs } = await list({ prefix: channelUploadPrefix(channelId, fileId), limit: 1 })
      return blobs[0]?.pathname ?? null
    },
  })
  const stored = await appendChannelEvents(ctx.db, channelId, ctx.user.id, planned)
  if (stored.length) {
    // Before publishing, so a refresh triggered by the message already counts the mention.
    if (ctx.channel.portalId) {
      await recordMentions(ctx.db, ctx.channel.portalId, channelId, ctx.user.id, stored).catch(
        (error) => console.warn('mentions failed', error),
      )
    }
    void publishMessages(ctx, stored)
  }

  // Deleting a message also deletes its attachment.
  const toDelete = planned.flatMap((e) => (e.deleteFileId ? [e.deleteFileId] : []))
  if (toDelete.length) {
    const paths = await getChannelMeta(ctx.db, channelId, toDelete.map(metaKey.path))
    const blobs = [...paths.values()]
    if (blobs.length) await del(blobs).catch((error) => console.warn('blob delete failed', error))
  }

  return kit.json<ChatPostResponse>({ accepted: planned.map((e) => e.id), rejected })
}
