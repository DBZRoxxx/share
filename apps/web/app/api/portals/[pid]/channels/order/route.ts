import type { ErrorResponse } from '@share/shared'
import { channelOrderSchema } from '@share/shared/portal'
import { and, eq } from 'drizzle-orm'
import { channels } from '@/db/schema'
import { readBody, requirePortal } from '@/lib/portals/access'
import { reorder } from '@/lib/portals/channels'
import { visibleChannelIds } from '@/lib/portals/classes'
import { canManageChannels } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PUT', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Body: every channel id the caller sees, in the new order. Needs Gerenciar canais. */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canManageChannels)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, channelOrderSchema, kit.CORS)
  if (body instanceof Response) return body

  const current = await ctx.db
    .select({ id: channels.id, position: channels.position, name: channels.name })
    .from(channels)
    .where(eq(channels.portalId, ctx.portal.id))
  const visible = await visibleChannelIds(
    ctx.db,
    ctx.authz,
    ctx.membership!,
    current.map((c) => c.id),
  )
  const positions = reorder(current, body.ids, (id) => visible.has(id))
  if (!positions) {
    return kit.json<ErrorResponse>({ error: 'A lista de canais mudou. Tente de novo.' }, 409)
  }
  const updates = [...positions].map(([id, position]) =>
    ctx.db
      .update(channels)
      .set({ position })
      .where(and(eq(channels.id, id), eq(channels.portalId, ctx.portal.id))),
  )
  await ctx.db.batch(updates as [(typeof updates)[number], ...typeof updates])
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return new Response(null, { status: 204, headers: kit.CORS })
}
