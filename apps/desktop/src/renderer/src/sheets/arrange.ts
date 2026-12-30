import type { SheetLayout } from '@share/shared/sheet'

/** Arranging fields on the page: what the sheet editor does to a layout. */

const KEY_MAX = 32

/** The first unused key `<stem>_<n>`, shortening the stem when it is too long. */
export function freeKey(layout: SheetLayout, stem: string): string {
  const keys = new Set(layout.fields.map((f) => f.key))
  for (let i = 1; ; i++) {
    const suffix = `_${i}`
    const key = stem.slice(0, KEY_MAX - suffix.length) + suffix
    if (!keys.has(key)) return key
  }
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
