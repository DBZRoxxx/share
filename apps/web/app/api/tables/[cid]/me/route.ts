import type { ErrorResponse } from '@share/shared'
import { tableMeSchema, type TableDetail } from '@share/shared/table'
import { and, eq } from 'drizzle-orm'
import { characters, tableMembers } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** What the caller chooses for themselves at the mesa: the color of their dice, who they speak as. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.seat || ctx.seat.tag === 'espectador') {
    return forbiddenAtTable(kit.CORS, 'Espectadores só assistem.')
  }
  const body = await readBody(request, tableMeSchema, kit.CORS)
  if (body instanceof Response) return body
  const { characterId } = body
  if (characterId === null && ctx.seat.tag !== 'mestre') {
    return forbiddenAtTable(kit.CORS, 'Só o Mestre fala sem um personagem.')
  }
  if (characterId) {
    const [own] = await ctx.db
      .select({ id: characters.id })
      .from(characters)
      .where(
        and(
          eq(characters.id, characterId),
          eq(characters.channelId, ctx.channel.id),
          eq(characters.ownerId, ctx.user.id),
        ),
      )
      .limit(1)
    if (!own) {
      return kit.json<ErrorResponse>({ error: 'Escolha uma ficha sua desta mesa.' }, 400)
    }
  }
  await ctx.db
    .update(tableMembers)
    .set(body)
    .where(and(eq(tableMembers.channelId, ctx.channel.id), eq(tableMembers.userId, ctx.user.id)))
  // Who the Mestre speaks as shows only when they do.
  if (body.diceColor !== undefined || ctx.seat.tag !== 'mestre') {
    void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
  }
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}
