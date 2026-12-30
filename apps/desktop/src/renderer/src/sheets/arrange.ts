import {
  sheetKeys,
  VALUE_COLUMN,
  type ListCell,
  type ListColumn,
  type ListItem,
  type SheetField,
  type SheetLayout,
} from '@share/shared/sheet'
import { slugKey } from '@share/shared/sheet-import'

/** Arranging fields on the page: what the sheet editor does to a layout. */

const KEY_MAX = 32

/**
 * The first unused key `<stem>_<n>`, shortening the stem when it is too long.
 * `taken` are keys about to be used that are not in the layout yet.
 */
export function freeKey(
  layout: SheetLayout,
  stem: string,
  taken: ReadonlySet<string> = new Set(),
): string {
  const used = sheetKeys(layout.fields)
  for (let i = 1; ; i++) {
    const suffix = `_${i}`
    const key = stem.slice(0, KEY_MAX - suffix.length) + suffix
    if (!used.has(key) && !taken.has(key)) return key
  }
}

/** A free key that reads like the label ("Luta corporal" → `luta_corporal`). */
export function keyFromLabel(layout: SheetLayout, label: string): string {
  const key = slugKey(label)
  return sheetKeys(layout.fields).has(key) ? freeKey(layout, key) : key
}

/** `n` new list items, "Linha <from>" onwards, with free keys. */
export function newItems(layout: SheetLayout, n: number, from = 1) {
  const taken = new Set<string>()
  return Array.from({ length: n }, (_, i) => {
    const key = freeKey(layout, 'linha', taken)
    taken.add(key)
    return { key, label: `Linha ${from + i}` }
  })
}

/** An item with what one column starts with changed (undefined clears it). */
export function withDefault(
  item: ListItem,
  columnKey: string,
  value: ListCell | undefined,
): ListItem {
  if (columnKey === VALUE_COLUMN)
    return { ...item, default: typeof value === 'number' ? value : undefined }
  const { [columnKey]: _old, ...cells } = item.cells ?? {}
  if (value !== undefined) cells[columnKey] = value
  return { ...item, cells: Object.keys(cells).length ? cells : undefined }
}

/** The items after a column is replaced (null: removed), keeping what still applies. */
export function replaceColumn(
  items: ListItem[],
  from: ListColumn,
  to: ListColumn | null,
): ListItem[] {
  if (to?.key === from.key && to.type === from.type) return items
  return items.map((item) => {
    const value = from.key === VALUE_COLUMN ? item.default : item.cells?.[from.key]
    const cleared = withDefault(item, from.key, undefined)
    return to && to.type === from.type ? withDefault(cleared, to.key, value) : cleared
  })
}

/** A new column with a name and a key the list does not have yet. */
export function newColumn(columns: ListColumn[]): ListColumn {
  for (let n = columns.length + 1; ; n++) {
    const key = `coluna_${n}`
    if (!columns.some((c) => c.key === key)) return { key, label: `Coluna ${n}`, type: 'number' }
  }
}

/** A copy of a field a little to the side, with its own id and keys. */
export function copyField(layout: SheetLayout, source: SheetField): SheetField {
  const taken = new Set<string>()
  const next = (key: string) => {
    const free = freeKey(layout, key.replace(/_\d+$/, ''), taken)
    taken.add(free)
    return free
  }
  const copy = {
    ...source,
    id: crypto.randomUUID(),
    key: next(source.key),
    x: source.x + 5,
    y: source.y + 5,
  }
  if (copy.type === 'list' && copy.items)
    copy.items = copy.items.map((item) => ({ ...item, key: next(item.key) }))
  return copy
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/** Avoids 94.99999999 after adding decimals. */
const tidy = (v: number) => Math.round(v * 1000) / 1000

/**
 * Moves fields together by (dx, dy) mm. The group stops at the page's edges
 * without changing the distances inside it. Returns the same layout when
 * nothing moves.
 */
export function moveFields(
  layout: SheetLayout,
  ids: readonly string[],
  dx: number,
  dy: number,
): SheetLayout {
  const group = layout.fields.filter((f) => ids.includes(f.id))
  if (!group.length) return layout
  const { w, h } = layout.size
  const left = Math.min(...group.map((f) => f.x))
  const top = Math.min(...group.map((f) => f.y))
  const right = Math.max(...group.map((f) => f.x + f.w))
  const bottom = Math.max(...group.map((f) => f.y + f.h))
  const mx = tidy(clamp(dx, -left, w - right))
  const my = tidy(clamp(dy, -top, h - bottom))
  if (!mx && !my) return layout
  return {
    ...layout,
    fields: layout.fields.map((f) =>
      ids.includes(f.id) ? { ...f, x: tidy(f.x + mx), y: tidy(f.y + my) } : f,
    ),
  }
}
