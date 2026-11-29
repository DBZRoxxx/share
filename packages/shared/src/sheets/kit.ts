import { SHEET_SIZES, type SheetField, type SheetLayout } from '../sheet'

/**
 * Helpers to lay out the ready-made sheets in millimetres. Each field's id is
 * its key. Layouts are original; only the names of game mechanics come from
 * the systems.
 */

/** Every optional property any field type may carry; `make` casts to the right one. */
type Extra = {
  editableBy?: 'owner' | 'mestre'
  align?: 'left' | 'center' | 'right'
  size?: 'sm' | 'md' | 'lg'
  default?: string | number
  formula?: string
  mod?: string
  roll?: string
  max?: string
  seat?: boolean
  count?: number
  rows?: number
  options?: { label: string; value?: number }[]
}

export const MARGIN = 10
export const A4 = SHEET_SIZES.a4

function make(
  type: SheetField['type'],
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Extra = {},
): SheetField {
  return {
    id: key,
    key,
    type,
    label,
    page,
    x,
    y,
    w,
    h,
    editableBy: 'owner',
    ...extra,
  } as SheetField
}

export const title = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h = 7,
) => make('title', key, label, page, x, y, w, h, { size: 'md' })
export const text = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h = 11,
  extra: Extra = {},
) => make('text', key, label, page, x, y, w, h, extra)
export const longtext = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
) => make('longtext', key, label, page, x, y, w, h)
export const number = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h = 13,
  extra: Extra = {},
) => make('number', key, label, page, x, y, w, h, { align: 'center', ...extra })
export const attribute = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Extra = {},
) => make('attribute', key, label, page, x, y, w, h, { align: 'center', ...extra })
export const resource = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h = 15,
  extra: Extra = {},
) => make('resource', key, label, page, x, y, w, h, extra)
export const checkboxes = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  count: number,
) => make('checkboxes', key, label, page, x, y, w, h, { count } as Extra)
export const select = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  options: { label: string; value?: number }[],
) => make('select', key, label, page, x, y, w, h, { options } as Extra)
export const list = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  rows: number,
) => make('list', key, label, page, x, y, w, h, { rows } as Extra)
export const roll = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
  template: string,
) => make('roll', key, label, page, x, y, w, h, { roll: template } as Extra)
export const image = (
  key: string,
  label: string,
  page: number,
  x: number,
  y: number,
  w: number,
  h: number,
) => make('image', key, label, page, x, y, w, h)

/** `"Força"` → `"forca"`: a key from a label. */
export function slug(label: string): string {
  return label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28)
}

export function layout(fields: SheetField[], pages = 1): SheetLayout {
  return { size: { w: A4.w, h: A4.h }, pages, fields }
}
