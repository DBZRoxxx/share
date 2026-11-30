import type { ErrorResponse } from '@share/shared'
import { rsvpSchema, type TableDetail } from '@share/shared/table'
import { tableMembers, tableRsvps } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { requireTable } from '@/lib/tables/access'
import { tableDetail, upcoming } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** "Vou" / "Não vou" for the next session. Answering puts the person at the mesa. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, rsvpSchema, kit.CORS)
  if (body instanceof Response) return body
  const at = upcoming(ctx.table.nextSessionAt)
  if (!at) return kit.json<ErrorResponse>({ error: 'Não há sessão marcada.' }, 409)
  await ctx.db.batch([
    ctx.db
      .insert(tableMembers)
      .values({ channelId: ctx.channel.id, userId: ctx.user.id })
      .onConflictDoNothing(),
    ctx.db
      .insert(tableRsvps)
      .values({
        channelId: ctx.channel.id,
        userId: ctx.user.id,
        answer: body.answer,
        sessionAt: at,
      })
      .onConflictDoUpdate({
        target: [tableRsvps.channelId, tableRsvps.userId],
        set: { answer: body.answer, sessionAt: at },
      }),
  ])
  void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  void publishPortal(ctx.portal.id, { type: 'channels' })
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}
