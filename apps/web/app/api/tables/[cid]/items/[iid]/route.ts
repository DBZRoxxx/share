import type { ErrorResponse } from '@share/shared'
import { tableItemPatchSchema, type TableItem } from '@share/shared/items'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { tableItems } from '@/db/schema'
import { keepAlive } from '@/lib/keep-alive'
import { readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { isItemImage } from '@/lib/sheets/data'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { dropItemImage, toItem } from '@/lib/tables/items'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; iid: string }> }

/** The item, for the mesa's Mestre only. */
async function requireItem(request: Request, { params }: Params) {
  const { cid, iid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (ctx.seat?.tag !== 'mestre') return forbiddenAtTable(kit.CORS, 'Só o Mestre muda os itens.')
  const [item] = z.uuid().safeParse(iid).success
    ? await ctx.db
        .select()
        .from(tableItems)
        .where(and(eq(tableItems.id, iid), eq(tableItems.channelId, ctx.channel.id)))
        .limit(1)
    : []
  if (!item) {
    return kit.json<ErrorResponse>({ error: 'Item não encontrado.', code: 'not_found' }, 404)
  }
  return { ...ctx, item }
}

/** Changes the item. What was already given stays as it was. */
export async function PATCH(request: Request, params: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireItem(request, params)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, tableItemPatchSchema, kit.CORS)
  if (body instanceof Response) return body
  const { item } = ctx
  const newImage = body.imageUrl !== undefined && body.imageUrl !== item.imageUrl
  if (newImage && body.imageUrl && !isItemImage(body.imageUrl, ctx.channel.id)) {
    return kit.json<ErrorResponse>({ error: 'Imagem inválida.' }, 400)
  }
  const [row] = await ctx.db
    .update(tableItems)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(tableItems.id, item.id))
    .returning()
  if (newImage && item.imageUrl) {
    void keepAlive(dropItemImage(ctx.db, ctx.channel.id, item.imageUrl))
  }
  return kit.json<TableItem>(toItem(row ?? item))
}

/** Deletes the item from the Mestre's list. What was already given stays. */
export async function DELETE(request: Request, params: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireItem(request, params)
  if (ctx instanceof Response) return ctx
  const { item } = ctx
  await ctx.db.delete(tableItems).where(eq(tableItems.id, item.id))
  if (item.imageUrl) void keepAlive(dropItemImage(ctx.db, ctx.channel.id, item.imageUrl))
  return new Response(null, { status: 204, headers: kit.CORS })
}
