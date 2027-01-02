import { describe, expect, it } from 'vitest'
import { withItem } from './items'
import {
  cleanValue,
  evaluateSheet,
  INVENTORY_ROWS_MAX,
  isInventory,
  listRows,
  sheetLayoutSchema,
  type ListField,
  type ListRow,
  type SheetLayout,
} from './sheet'

const ITEM = '11111111-1111-4111-8111-111111111111'
const PICTURE = 'https://x.public.blob.vercel-storage.com/items/m/a.webp'
const bag = {
  id: 'bag',
  key: 'inventario',
  label: 'Inventário',
  type: 'list',
  page: 0,
  x: 10,
  y: 10,
  w: 90,
  h: 60,
  editableBy: 'owner',
  rows: 4,
  dynamic: true,
  inventory: true,
  nameLabel: 'Item',
  columns: [
    { key: 'qtd', label: 'Qtd', type: 'number' },
    { key: 'peso', label: 'Peso', type: 'number' },
  ],
} as ListField
const potion = { id: ITEM, name: 'Poção', note: 'Cura 2d4', imageUrl: PICTURE }

describe('inventory fields', () => {
  it('are accepted in a sheet and add up like other lists', () => {
    const layout: SheetLayout = { size: { w: 210, h: 297 }, pages: 1, fields: [bag] }
    expect(sheetLayoutSchema.parse(layout).fields[0]).toEqual(bag)
    expect(isInventory(bag)).toBe(true)
    const rows = [
      { id: 'a', name: 'Corda', cells: { qtd: 2, peso: 5 } },
      { id: 'b', name: 'Tocha', cells: { qtd: 3, peso: 1 } },
    ]
    expect(evaluateSheet(layout, { inventario: rows })).toMatchObject({
      inventario_qtd: 5,
      inventario_peso: 6,
    })
  })

  it('keep what makes a line an item, and only inventories do', () => {
    const row = { id: 'a', name: 'Poção', cells: {}, image: PICTURE, note: 'x', itemId: ITEM }
    expect(cleanValue(bag, [{ ...row, extra: 1 }])).toEqual([row])
    expect(listRows(bag, [row])).toEqual([row])
    const list = { ...bag, inventory: undefined }
    expect(cleanValue(list, [row])).toEqual([{ id: 'a', name: 'Poção', cells: {} }])
    for (const bad of [{ image: 'http://x/a.png' }, { note: 'x'.repeat(1001) }, { itemId: 'no' }]) {
      expect(cleanValue(bag, [{ ...row, ...bad }])).toBeNull()
    }
  })

  it('hold more lines than other lists', () => {
    const rows = Array.from({ length: INVENTORY_ROWS_MAX }, (_, i) => ({
      id: `r${i}`,
      name: '',
      cells: {},
    }))
    expect(cleanValue(bag, rows)).toHaveLength(INVENTORY_ROWS_MAX)
    expect(cleanValue(bag, [...rows, { id: 'x', name: '', cells: {} }])).toBeNull()
    expect(withItem(bag, rows, potion, 1, 'new')).toBeNull()
  })
})

describe('withItem', () => {
  const given = withItem(bag, [], potion, 2, 'one')!

  it('copies the item into a new line', () => {
    expect(given).toEqual([
      {
        id: 'one',
        name: 'Poção',
        cells: { qtd: 2 },
        image: PICTURE,
        note: 'Cura 2d4',
        itemId: ITEM,
      },
    ])
  })

  it('adds to a copy left as it came, and not to one the player changed', () => {
    expect(withItem(bag, given, potion, 3, 'two')).toMatchObject([{ id: 'one', cells: { qtd: 5 } }])
    const renamed: ListRow[] = [{ ...given[0]!, name: 'Poção da vovó' }]
    expect(withItem(bag, renamed, potion, 1, 'two')!.map((r) => r.id)).toEqual(['one', 'two'])
  })

  it('always adds a line when the inventory does not count', () => {
    const plain = { ...bag, columns: [{ key: 'nota', label: 'Nota', type: 'text' }] } as ListField
    const once = withItem(plain, [], potion, 1, 'one')!
    expect(once[0]!.cells).toEqual({})
    expect(withItem(plain, once, potion, 1, 'two')).toHaveLength(2)
  })
})
