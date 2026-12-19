import type { ErrorResponse } from '@share/shared'
import { portalUpdateSchema, type PortalResponse } from '@share/shared/portal'
import { del, list } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { channels, portals } from '@/db/schema'
import { readBody, requirePortal } from '@/lib/portals/access'
import { liveBackgroundPrefix } from '@/lib/portals/live-layout'
import { forgetMemberPortals } from '@/lib/portals/member-cache'
import { canDeletePortal, canEditPortal, canView } from '@/lib/portals/permissions'
import { memberIds, portalSummary, touched } from '@/lib/portals/store'
import { publicBlobAuth } from '@/lib/public-blob'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PATCH, DELETE', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  return kit.json<PortalResponse>({
    portal: await portalSummary(ctx.db, ctx.portal, ctx.membership!),
  })
}

/** Name, description, icon color and join mode. Needs Gerenciar Portal. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canEditPortal)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, portalUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  // A new icon only comes from POST /icon; here it can only be removed.
  if (body.iconUrl) {
    return kit.json<ErrorResponse>({ error: 'Envie o ícone pelo upload.' }, 400)
  }
  const [row] = await ctx.db
    .update(portals)
    .set({ ...body, ...touched() })
    .where(eq(portals.id, ctx.portal.id))
    .returning()
  void publishPortal(ctx.portal.id, { type: 'portal' })
  return kit.json<PortalResponse>({
    portal: await portalSummary(ctx.db, row ?? ctx.portal, ctx.membership!),
  })
}

/** Deletes the Portal with its channels, messages and files. Owner only. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canDeletePortal)
  if (ctx instanceof Response) return ctx

  const [members, channelRows] = await Promise.all([
    memberIds(ctx.db, ctx.portal.id),
    ctx.db
      .select({ id: channels.id, kind: channels.kind })
      .from(channels)
      .where(eq(channels.portalId, ctx.portal.id)),
  ])
  await ctx.db.delete(portals).where(eq(portals.id, ctx.portal.id))
  await forgetMemberPortals(members)

  // Files go after the rows: a failure here only leaves blobs that expire anyway.
  void deleteFiles(
    [...channelRows.map((c) => `channels/${c.id}/`), `sounds/${ctx.portal.id}/`],
    [
      ...channelRows.filter((c) => c.kind === 'table').map((c) => `tables/${c.id}/`),
      ...channelRows.filter((c) => c.kind === 'voice').map((c) => liveBackgroundPrefix(c.id)),
    ],
    ctx.portal.iconUrl,
  ).catch((error: unknown) => console.warn('portal file cleanup failed', error))

  await publishPortal(ctx.portal.id, { type: 'deleted' })
  await Promise.all(members.map((id) => publishUser(id, { type: 'portals' })))
  return new Response(null, { status: 204, headers: kit.CORS })
}

async function deleteFiles(prefixes: string[], publicPrefixes: string[], iconUrl: string | null) {
  for (const prefix of prefixes) {
    let cursor: string | undefined
    do {
      const page = await list({ prefix, cursor, limit: 1000 })
      if (page.blobs.length) await del(page.blobs.map((b) => b.url))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
  }
  const auth = publicBlobAuth()
  // Mesa scene images and Modo Live wallpapers live in the public store.
  if (auth) {
    for (const prefix of publicPrefixes) {
      const page = await list({ prefix, limit: 1000, ...auth })
      if (page.blobs.length)
        await del(
          page.blobs.map((b) => b.url),
          auth,
        )
    }
  }
  if (iconUrl && auth && iconUrl.includes('.public.blob.vercel-storage.com/')) {
    await del(iconUrl, auth)
  }
}
