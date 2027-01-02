import { z } from 'zod'
import {
  INVENTORY_ROWS_MAX,
  itemParts,
  ITEM_NOTE_MAX,
  LIST_NAME_MAX,
  QUANTITY_COLUMN,
  quantityColumn,
  type ListField,
  type ListRow,
} from './sheet'

/**
 * The items a Mestre keeps at a mesa to hand out. Giving one copies it into a
 * character's inventory: from there on it is the player's, who may change or
 * drop it, and changing the Mestre's item does not touch it.
 */

export const ITEMS_PER_TABLE_MAX = 500
export const ITEM_IMAGE_MAX_BYTES = 2 * 1024 * 1024

export interface TableItem {
  id: string
  name: string
  note: string
  imageUrl: string | null
  updatedAt: string
}

export interface TableItemsResponse {
  items: TableItem[]
}

const imageUrl = z
  .string()
  .max(500)
  .regex(/^https:\/\/\S+$/, 'Imagem inválida')

/** `POST /api/tables/<cid>/items` */
export const tableItemSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome ao item').max(LIST_NAME_MAX),
  note: z.string().trim().max(ITEM_NOTE_MAX).default(''),
  imageUrl: imageUrl.nullable().default(null),
})
export type TableItemInput = z.infer<typeof tableItemSchema>

/** `PATCH /api/tables/<cid>/items/<iid>` */
export const tableItemPatchSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome ao item').max(LIST_NAME_MAX).optional(),
  note: z.string().trim().max(ITEM_NOTE_MAX).optional(),
  imageUrl: imageUrl.nullable().optional(),
})

/** `POST /api/tables/<cid>/items/image`: where the picture is. */
export interface ItemImageResponse {
  url: string
}

export const ITEM_QUANTITY_MAX = 9999

/** `POST /api/characters/<id>/items`: the Mestre gives one of the mesa's items. */
export const giveItemSchema = z.object({
  itemId: z.string().uuid(),
  quantity: z.number().int().min(1).max(ITEM_QUANTITY_MAX).default(1),
  /** The inventory it goes to (the sheet's first when absent). */
  field: z.string().max(40).optional(),
})
export type GiveItem = z.infer<typeof giveItemSchema>

/**
 * An inventory with an item given: one more line, or more of a line the player
 * left as it came. Null when there is no room.
 */
export function withItem(
  f: ListField,
  rows: ListRow[],
  item: Pick<TableItem, 'id' | 'name' | 'note' | 'imageUrl'>,
  quantity: number,
  newId: string,
): ListRow[] | null {
  const counts = quantityColumn(f)
  const same = counts && rows.find((r) => isCopy(r, item))
  if (same) {
    const had = same.cells[QUANTITY_COLUMN]
    const total = (typeof had === 'number' ? had : 0) + quantity
    return rows.map((r) =>
      r.id === same.id ? { ...r, cells: { ...r.cells, [QUANTITY_COLUMN]: total } } : r,
    )
  }
  if (rows.length >= INVENTORY_ROWS_MAX) return null
  return [
    ...rows,
    {
      id: newId,
      name: item.name,
      cells: counts ? { [QUANTITY_COLUMN]: quantity } : {},
      ...itemParts({ image: item.imageUrl ?? undefined, note: item.note, itemId: item.id }),
    },
  ]
}

const isCopy = (r: ListRow, item: Pick<TableItem, 'id' | 'name' | 'note' | 'imageUrl'>) =>
  r.itemId === item.id &&
  r.name === item.name &&
  (r.note ?? '') === item.note &&
  (r.image ?? null) === item.imageUrl
