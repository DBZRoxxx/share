import type { ErrorResponse } from '@share/shared'
import { channelUpdateSchema, type PortalChannel } from '@share/shared/portal'
import { del, list } from '@vercel/blob'
import { and, count, eq } from 'drizzle-orm'
import { channels } from '@/db/schema'
import { readBody, requireChannel } from '@/lib/portals/access'
import { toChannel } from '@/lib/portals/channels'
import { deleteLiveBackgrounds } from '@/lib/portals/live-layout'
import { canManageChannels } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

const notPortal = () =>
  kit.json<ErrorResponse>({ error: 'Canal não encontrado.', code: 'not_found' }, 404)

/** Renames a channel or changes its topic. Needs Gerenciar canais. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') return notPortal()
  const body = await readBody(request, channelUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  const [row] = await ctx.db
    .update(channels)
    .set(body)
    .where(eq(channels.id, ctx.channel.id))
    .returning()
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<PortalChannel>(toChannel(row ?? ctx.channel, ctx.perms, ctx.authz, ctx.overrides))
}

/** Deletes a channel with its messages and files. A Portal keeps at least one text channel. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal') return notPortal()

  if (ctx.channel.kind === 'text') {
    const [texts] = await ctx.db
      .select({ n: count() })
      .from(channels)
      .where(and(eq(channels.portalId, ctx.portal.id), eq(channels.kind, 'text')))
    if ((texts?.n ?? 0) <= 1) {
      return kit.json<ErrorResponse>(
        { error: 'O Portal precisa de pelo menos um canal de texto.', code: 'last_text_channel' },
        409,
      )
    }
  }
  await ctx.db.delete(channels).where(eq(channels.id, ctx.channel.id))
  void publishPortal(ctx.portal.id, { type: 'channels' })

  if (ctx.channel.kind === 'text') {
    void deletePrefix(`channels/${ctx.channel.id}/`).catch((error: unknown) =>
      console.warn('channel file cleanup failed', error),
    )
  }
  if (ctx.channel.kind === 'voice') {
    void deleteLiveBackgrounds(ctx.channel.id).catch((error: unknown) =>
      console.warn('channel wallpaper cleanup failed', error),
    )
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}

async function deletePrefix(prefix: string) {
  let cursor: string | undefined
  do {
    const page = await list({ prefix, cursor, limit: 1000 })
    if (page.blobs.length) await del(page.blobs.map((b) => b.url))
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
}
