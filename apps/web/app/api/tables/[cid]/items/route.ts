import type { ErrorResponse } from '@share/shared'
import {
  ITEMS_PER_TABLE_MAX,
  tableItemSchema,
  type TableItem,
  type TableItemsResponse,
} from '@share/shared/items'
import { asc, count, eq } from 'drizzle-orm'
import { tableItems } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { isItemImage } from '@/lib/sheets/data'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { toItem } from '@/lib/tables/items'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** The items the mesa's Mestre keeps to hand out. Only the Mestre sees them. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (ctx.seat?.tag !== 'mestre') return forbiddenAtTable(kit.CORS, 'Só o Mestre vê os itens.')
  const rows = await ctx.db
    .select()
    .from(tableItems)
    .where(eq(tableItems.channelId, ctx.channel.id))
    .orderBy(asc(tableItems.name))
  return kit.json<TableItemsResponse>({ items: rows.map(toItem) })
}

export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (ctx.seat?.tag !== 'mestre') return forbiddenAtTable(kit.CORS, 'Só o Mestre cria itens.')
  const body = await readBody(request, tableItemSchema, kit.CORS)
  if (body instanceof Response) return body
  if (body.imageUrl && !isItemImage(body.imageUrl, ctx.channel.id)) {
    return kit.json<ErrorResponse>({ error: 'Imagem inválida.' }, 400)
  }
  const [total] = await ctx.db
    .select({ n: count() })
    .from(tableItems)
    .where(eq(tableItems.channelId, ctx.channel.id))
  if ((total?.n ?? 0) >= ITEMS_PER_TABLE_MAX) {
    return kit.json<ErrorResponse>(
      { error: `A mesa já tem ${ITEMS_PER_TABLE_MAX} itens, o máximo.` },
      409,
    )
  }
  const [row] = await ctx.db
    .insert(tableItems)
    .values({ ...body, channelId: ctx.channel.id, createdBy: ctx.user.id })
    .returning()
  return kit.json<TableItem>(toItem(row!), 201)
}
