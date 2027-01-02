import type { ErrorResponse } from '@share/shared'
import { giveItemSchema, withItem } from '@share/shared/items'
import {
  isInventory,
  listRows,
  type CharacterData,
  type CharacterResponse,
  type SheetLayout,
} from '@share/shared/sheet'
import { and, eq } from 'drizzle-orm'
import { tableItems } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { characterResponse, requireCharacter } from '@/lib/sheets/access'
import { CHARACTER_DATA_MAX, INVENTORY_FULL } from '@/lib/sheets/data'
import { notifyCharacter } from '@/lib/sheets/notify'
import { saveCharacter } from '@/lib/sheets/save'
import { forbiddenAtTable } from '@/lib/tables/access'
import { toItem } from '@/lib/tables/items'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS

const NO_INVENTORY =
  'Esta ficha não tem inventário. Adicione o campo no editor da ficha e publique.'

type Params = { params: Promise<{ id: string }> }

/** The Mestre gives the character one of the mesa's items: a copy of it goes to their inventory. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.isMestre) return forbiddenAtTable(kit.CORS, 'Só o Mestre dá itens.')
  const body = await readBody(request, giveItemSchema, kit.CORS)
  if (body instanceof Response) return body
  const layout = characterResponse(ctx).template.layout as SheetLayout
  const field = layout.fields.filter(isInventory).find((f) => !body.field || f.key === body.field)
  if (!field) return kit.json<ErrorResponse>({ error: NO_INVENTORY }, 400)
  const [item] = await ctx.db
    .select()
    .from(tableItems)
    .where(and(eq(tableItems.id, body.itemId), eq(tableItems.channelId, ctx.channel.id)))
    .limit(1)
  if (!item) return kit.json<ErrorResponse>({ error: 'Este item não existe mais.' }, 404)
  const lineId = crypto.randomUUID()
  const saved = await saveCharacter(ctx.db, ctx.character, (row) => {
    const data = row.data as CharacterData
    const rows = withItem(
      field,
      listRows(field, data[field.key]),
      toItem(item),
      body.quantity,
      lineId,
    )
    if (!rows) return { error: INVENTORY_FULL, status: 409 }
    const next = { ...data, [field.key]: rows }
    if (JSON.stringify(next).length > CHARACTER_DATA_MAX) {
      return { error: 'A ficha ficou grande demais.', status: 413 }
    }
    return { data: next }
  })
  if (!saved) return kit.json<ErrorResponse>({ error: 'Personagem não encontrado.' }, 404)
  if ('error' in saved) return kit.json<ErrorResponse>({ error: saved.error }, saved.status)
  void notifyCharacter(ctx.db, saved.row)
  return kit.json<CharacterResponse>(characterResponse(ctx, saved.row))
}
