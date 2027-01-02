import { z } from 'zod'
import { diceProblem, parseDice } from './dice'
import { hexColorSchema } from './live-layout'
import type { SheetPdfInfo } from './sheet-import'
import {
  evaluateFormula,
  FORMULA_MAX,
  FormulaError,
  formulaRefs,
  parseFormula,
  renderRoll,
  rollFormulas,
} from './sheet-formula'

/**
 * Character sheets: a template is a printed-page layout (A4 by default) of
 * fields placed in millimetres; a character fills the fields. Formulas and
 * rolls refer to other fields by key (`@des_mod`).
 */

export const SHEET_PAGES_MAX = 4
export const SHEET_FIELDS_MAX = 250
export const SHEET_SIZES = {
  a4: { label: 'A4', w: 210, h: 297 },
  a5: { label: 'A5', w: 148, h: 210 },
  letter: { label: 'Carta', w: 216, h: 279 },
} as const

/** Text sizes a field can have, in px at 100% zoom. */
export const SHEET_TEXT_PX = { min: 10, max: 64 } as const

export const FIELD_TYPES = [
  'title',
  'text',
  'longtext',
  'number',
  'attribute',
  'resource',
  'checkboxes',
  'select',
  'list',
  'roll',
  'image',
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export const FIELD_LABEL: Record<FieldType, string> = {
  title: 'Título',
  text: 'Texto',
  longtext: 'Texto longo',
  number: 'Número',
  attribute: 'Atributo com modificador',
  resource: 'Recurso com máximo',
  checkboxes: 'Caixinhas',
  select: 'Escolha',
  list: 'Lista',
  roll: 'Botão de rolagem',
  image: 'Imagem',
}

export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,31}$/
const keySchema = z.string().regex(KEY_PATTERN, 'Chave: letras minúsculas, números e _')

export const LIST_ROWS_MAX = 40
export const LIST_COLUMNS_MAX = 6
export const LIST_TEXT_MAX = 200
/** The name of a line the player added. */
export const LIST_NAME_MAX = 100
/** An inventory holds more lines than other lists. */
export const INVENTORY_ROWS_MAX = 100
/** An item's description. */
export const ITEM_NOTE_MAX = 1000
/** `value` is what formulas see; without it, the option's position. */
const optionsSchema = z
  .array(z.object({ label: z.string().trim().min(1).max(40), value: z.number().optional() }))
  .min(1)
  .max(20)
export type SelectOption = z.infer<typeof optionsSchema>[number]

const columnBase = { key: keySchema, label: z.string().trim().max(60) }
const listColumnSchema = z.discriminatedUnion('type', [
  z.object({ ...columnBase, type: z.literal('number') }),
  z.object({ ...columnBase, type: z.literal('text') }),
  z.object({ ...columnBase, type: z.literal('select'), options: optionsSchema }),
])
export type ListColumn = z.infer<typeof listColumnSchema>
/** What a cell holds: a number, a text or the position of an option. */
export type ListCell = number | string

const listItemSchema = z.object({
  key: keySchema,
  label: z.string().trim().max(60),
  /** The number of the `valor` column until someone fills it (0 without it). */
  default: z.number().optional(),
  /** What the other columns start with, by column key. */
  cells: z.record(keySchema, z.union([z.number(), z.string().max(LIST_TEXT_MAX)])).optional(),
})
export type ListItem = z.infer<typeof listItemSchema>

const mm = z.number().min(0).max(1000)
const formula = z.string().trim().max(FORMULA_MAX)

const base = {
  id: z.string().min(1).max(40),
  key: keySchema,
  label: z.string().trim().max(60),
  page: z
    .number()
    .int()
    .min(0)
    .max(SHEET_PAGES_MAX - 1),
  x: mm,
  y: mm,
  w: mm.min(3),
  h: mm.min(3),
  /** Who fills it: the character's owner (and the Mestre), or only the Mestre. */
  editableBy: z.enum(['owner', 'mestre']).default('owner'),
  align: z.enum(['left', 'center', 'right']).optional(),
  /** The text's size in px at 100% zoom; the names are from older and ready-made sheets. */
  size: z
    .union([
      z.enum(['sm', 'md', 'lg']),
      z.number().int().min(SHEET_TEXT_PX.min).max(SHEET_TEXT_PX.max),
    ])
    .optional(),
}

export const sheetFieldSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('title') }),
  z.object({ ...base, type: z.literal('text'), default: z.string().max(200).optional() }),
  z.object({ ...base, type: z.literal('longtext') }),
  z.object({
    ...base,
    type: z.literal('number'),
    /** Computed (read-only) when set. */
    formula: formula.optional(),
    /** Roll when clicked (e.g. `1d20+{@furtividade}`): a skill total from a PDF. */
    roll: formula.optional(),
    default: z.number().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('attribute'),
    /** Modifier, available as `@<key>_mod` (e.g. `mod(@for)`). */
    mod: formula.optional(),
    /** Roll when clicked (e.g. `1d20+{@for_mod}`). */
    roll: formula.optional(),
    default: z.number().optional(),
  }),
  z.object({
    ...base,
    type: z.literal('resource'),
    /** Computed maximum; without it the player writes the maximum. `@<key>_max`. */
    max: formula.optional(),
    /** Shown as a bar on the player's seat at the mesa. */
    seat: z.boolean().optional(),
    /** The bar's color; without it, the life bar's red. */
    color: hexColorSchema.optional(),
    /** Counts up (cold, stress): new characters start at 0 instead of at the maximum. */
    startsEmpty: z.boolean().optional(),
  }),
  z.object({ ...base, type: z.literal('checkboxes'), count: z.number().int().min(1).max(20) }),
  z.object({
    ...base,
    type: z.literal('select'),
    /** `value` is what formulas see (`@<key>`); without it, the option's position. */
    options: optionsSchema,
  }),
  z.object({
    ...base,
    type: z.literal('list'),
    /** Blank lines to write on, when the list has no `items`. */
    rows: z.number().int().min(1).max(LIST_ROWS_MAX),
    /** Named lines; formulas see each one's first number as `@<item key>`. */
    items: z.array(listItemSchema).min(1).max(LIST_ROWS_MAX).optional(),
    /**
     * What each item has besides its name, for formulas `@<item>_<column>`.
     * Without it, one number with no heading (see `listColumns`).
     */
    columns: z.array(listColumnSchema).min(1).max(LIST_COLUMNS_MAX).optional(),
    /** The player adds, names and removes the lines (`ListRow`); then it has no `items`. */
    dynamic: z.boolean().optional(),
    /**
     * A dynamic list whose lines are items: with an image and a description
     * (`ListRow`), some of them handed out by the Mestre (see items.ts).
     */
    inventory: z.boolean().optional(),
    /** The heading over the items' names. */
    nameLabel: z.string().trim().max(60).optional(),
    /** Shows the items by name instead of in the order they were added (see `listItems`). */
    sorted: z.boolean().optional(),
  }),
  z.object({ ...base, type: z.literal('roll'), roll: formula.min(1) }),
  z.object({ ...base, type: z.literal('image') }),
])

export type SheetField = z.infer<typeof sheetFieldSchema>
export type SheetFieldInput = z.input<typeof sheetFieldSchema>

export const sheetLayoutSchema = z
  .object({
    size: z.object({ w: z.number().min(100).max(600), h: z.number().min(100).max(600) }),
    pages: z.number().int().min(1).max(SHEET_PAGES_MAX),
    fields: z.array(sheetFieldSchema).max(SHEET_FIELDS_MAX),
  })
  .superRefine((layout, ctx) => {
    const problem = layoutProblem(layout)
    if (problem) ctx.addIssue({ code: 'custom', message: problem })
  })

export type SheetLayout = z.infer<typeof sheetLayoutSchema>

/** What a character stores for one field. */
export type FieldValue =
  | string
  | number
  | boolean[]
  | string[]
  | { value: number; max?: number }
  /** A list with items: its cells (see `cellId`). */
  | Record<string, ListCell>
  /** A dynamic list. */
  | ListRow[]

/** A line the player added to a dynamic list. */
export interface ListRow {
  /** Tells the lines apart; never changes. */
  id: string
  name: string
  /** What was filled in, by column key. */
  cells: Record<string, ListCell>
  /** In an inventory: the item's picture and description. */
  image?: string
  note?: string
  /** In an inventory: the Mestre's item this line is a copy of. */
  itemId?: string
}
export type CharacterData = Record<string, FieldValue>

/** Fields that hold no data. */
export const isStatic = (f: SheetField) => f.type === 'title' || f.type === 'roll'
/** Fields whose value is computed. */
export const isComputed = (f: SheetField) => f.type === 'number' && !!f.formula

/** The first thing wrong with a layout (keys, formulas, pages), or null. */
export function layoutProblem(layout: { pages: number; fields: SheetField[] }): string | null {
  const keys = new Set<string>()
  const ids = new Set<string>()
  for (const f of layout.fields) {
    for (const key of fieldKeys(f)) {
      if (keys.has(key)) return `Chave repetida: ${key}`
      keys.add(key)
    }
    if (ids.has(f.id)) return `Campo repetido: ${f.id}`
    ids.add(f.id)
    if (f.type === 'list' && f.columns) {
      const columns = f.columns.map((c) => c.key)
      const twice = columns.find((key, i) => columns.indexOf(key) !== i)
      if (twice) return `Coluna repetida: ${twice}`
    }
    if (f.page >= layout.pages) return `“${f.label || f.key}” está numa página que não existe`
  }
  const all = sheetKeys(layout.fields)
  for (const f of layout.fields) {
    const problem = fieldFormulaProblem(f, all)
    if (problem) return problem
  }
  try {
    evaluateSheet(layout as SheetLayout, {})
  } catch (error) {
    return error instanceof Error ? error.message : 'Fórmulas em ciclo'
  }
  return null
}

export type ListField = Extract<SheetField, { type: 'list' }>

/** Whether a field is an inventory. */
export const isInventory = (f: SheetField): f is ListField & { inventory: true } =>
  f.type === 'list' && !!f.dynamic && !!f.inventory

/** The most lines a dynamic list takes. */
export const rowsMax = (f: ListField) => (isInventory(f) ? INVENTORY_ROWS_MAX : LIST_ROWS_MAX)

/** The column with how many of an item there are. */
export const QUANTITY_COLUMN = 'qtd'

/** An inventory's quantity column, unless the Mestre took it out of the sheet. */
export const quantityColumn = (f: ListField) =>
  listColumns(f).find((c) => c.key === QUANTITY_COLUMN && c.type === 'number')

/** The column a list has before anyone adds others. Its cells are stored by item key alone. */
export const VALUE_COLUMN = 'valor'
const PLAIN_COLUMNS: ListColumn[] = [{ key: VALUE_COLUMN, label: '', type: 'number' }]

export const listColumns = (f: ListField): ListColumn[] => f.columns ?? PLAIN_COLUMNS

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })
/** Orders names as a person would, the empty ones last. */
const byName = (a: string, b: string) =>
  Number(!a.trim()) - Number(!b.trim()) || collator.compare(a, b)

/** A list's items in the order the sheet shows them; unnamed ones go last when sorted. */
export const listItems = (f: ListField): ListItem[] =>
  f.sorted ? [...(f.items ?? [])].sort((a, b) => byName(a.label, b.label)) : (f.items ?? [])

/** The name formulas use for a cell. */
export const cellName = (item: ListItem, column: ListColumn) => `${item.key}_${column.key}`

/** The columns formulas can read. */
const numericColumns = (f: ListField) => listColumns(f).filter((c) => c.type !== 'text')

/** The name formulas use for the sum of a dynamic list's column. */
export const columnSumName = (f: ListField, column: ListColumn) => `${f.key}_${column.key}`

const ROW_ID = /^[\w-]{1,40}$/

/** The lines of a dynamic list, without cells that no longer fit their column. */
export function listRows(f: ListField, value: FieldValue | undefined): ListRow[] {
  if (!Array.isArray(value)) return []
  const rows: ListRow[] = []
  for (const [i, row] of value.entries()) {
    // Written before the list was dynamic: each line becomes a name.
    if (typeof row === 'string') {
      if (row.trim()) rows.push({ id: `l${i}`, name: row.slice(0, LIST_NAME_MAX), cells: {} })
    } else if (typeof row === 'object' && row) {
      const cells: Record<string, ListCell> = {}
      for (const c of listColumns(f)) {
        const v = row.cells[c.key]
        if (fitsColumn(c, v)) cells[c.key] = v
      }
      rows.push({ id: row.id, name: row.name, cells, ...(isInventory(f) && itemParts(row)) })
    }
  }
  return rows
}

/** What makes a line an item, leaving out what it does not have. */
export const itemParts = ({ image, note, itemId }: Pick<ListRow, 'image' | 'note' | 'itemId'>) => ({
  ...(image && { image }),
  ...(note && { note }),
  ...(itemId && { itemId }),
})

/** The same lines by name, for a sorted list. */
export const sortedRows = (rows: ListRow[]) => [...rows].sort((a, b) => byName(a.name, b.name))

/** What a line of a dynamic list shows in a column. */
export const rowCell = (row: ListRow, column: ListColumn): ListCell =>
  row.cells[column.key] ?? (column.type === 'text' ? '' : 0)

const itemSchema = z.object({
  image: z
    .string()
    .max(500)
    .regex(/^https:\/\/\S+$/)
    .optional(),
  note: z.string().max(ITEM_NOTE_MAX).optional(),
  itemId: z.string().uuid().optional(),
})

function cleanRows(f: ListField, value: unknown): ListRow[] | null {
  if (!Array.isArray(value) || value.length > rowsMax(f)) return null
  const out: ListRow[] = []
  const ids = new Set<string>()
  for (const row of value as unknown[]) {
    if (typeof row !== 'object' || row === null) return null
    const { id, name, cells, ...rest } = row as Record<string, unknown>
    if (typeof id !== 'string' || !ROW_ID.test(id) || ids.has(id)) return null
    if (typeof name !== 'string' || name.length > LIST_NAME_MAX) return null
    if (typeof cells !== 'object' || cells === null) return null
    ids.add(id)
    const clean: Record<string, ListCell> = {}
    for (const c of listColumns(f)) {
      if (!Object.hasOwn(cells, c.key)) continue
      const v = (cells as Record<string, unknown>)[c.key]
      if (!fitsColumn(c, v)) return null
      clean[c.key] = v
    }
    const item = isInventory(f) ? itemSchema.safeParse(rest) : null
    if (item && !item.success) return null
    out.push({ id, name, cells: clean, ...(item && itemParts(item.data)) })
  }
  return out
}

/** The names a field owns: its key and, for a list, those of its columns or of its items and their cells. */
export const fieldKeys = (f: SheetField): string[] =>
  f.type === 'list' && f.dynamic
    ? [f.key, ...numericColumns(f).map((c) => columnSumName(f, c))]
    : f.type === 'list' && f.items
      ? [
          f.key,
          ...f.items.flatMap((i) => [
            i.key,
            ...(f.columns ? numericColumns(f).map((c) => cellName(i, c)) : []),
          ]),
        ]
      : [f.key]

/** Every name a formula can use: the keys plus the derived `_mod` and `_max`. */
export function sheetKeys(fields: SheetField[]): Set<string> {
  const keys = new Set<string>()
  for (const f of fields) {
    for (const key of fieldKeys(f)) keys.add(key)
    if (f.type === 'attribute') keys.add(`${f.key}_mod`)
    if (f.type === 'resource') keys.add(`${f.key}_max`)
  }
  return keys
}

/** The first thing wrong with one field's formulas and rolls (given the sheet's keys), or null. */
export function fieldFormulaProblem(f: SheetField, keys: Set<string>): string | null {
  for (const source of formulasOf(f)) {
    try {
      if (source.kind === 'roll') {
        for (const formula of rollFormulas(source.text)) parseFormula(formula)
      } else {
        parseFormula(source.text)
      }
    } catch (error) {
      return `“${f.label || f.key}”: ${error instanceof FormulaError ? error.message : 'fórmula inválida'}`
    }
    for (const ref of formulaRefs(source.text)) {
      if (!keys.has(ref)) return `“${f.label || f.key}” usa @${ref}, que não existe`
    }
  }
  return null
}

function formulasOf(f: SheetField): { kind: 'formula' | 'roll'; text: string }[] {
  const out: { kind: 'formula' | 'roll'; text: string }[] = []
  if (f.type === 'number' && f.formula) out.push({ kind: 'formula', text: f.formula })
  if (f.type === 'number' && f.roll) out.push({ kind: 'roll', text: f.roll })
  if (f.type === 'attribute' && f.mod) out.push({ kind: 'formula', text: f.mod })
  if (f.type === 'attribute' && f.roll) out.push({ kind: 'roll', text: f.roll })
  if (f.type === 'resource' && f.max) out.push({ kind: 'formula', text: f.max })
  if (f.type === 'roll') out.push({ kind: 'roll', text: f.roll })
  return out
}

/** Numbers every formula can see, by key (`for`, `for_mod`, `pv`, `pv_max`, …). */
export type SheetNumbers = Record<string, number>

/**
 * Resolves every number on a sheet: stored values plus computed ones. Throws
 * when a formula is broken or formulas depend on each other in a cycle; with
 * `'zero'` those count as 0 and the rest still works (a formula being typed).
 */
export function evaluateSheet(
  layout: SheetLayout,
  data: CharacterData,
  onError: 'throw' | 'zero' = 'throw',
): SheetNumbers {
  const byKey = new Map<
    string,
    { field: SheetField; part: 'value' | 'mod' | 'max'; cell?: () => number }
  >()
  for (const f of layout.fields) {
    byKey.set(f.key, { field: f, part: 'value' })
    if (f.type === 'attribute') byKey.set(`${f.key}_mod`, { field: f, part: 'mod' })
    if (f.type === 'resource') byKey.set(`${f.key}_max`, { field: f, part: 'max' })
    if (f.type === 'list' && f.dynamic) {
      const rows = listRows(f, data[f.key])
      for (const c of numericColumns(f))
        byKey.set(columnSumName(f, c), {
          field: f,
          part: 'value',
          cell: () => rows.reduce((sum, row) => sum + cellNumber(c, rowCell(row, c)), 0),
        })
    } else if (f.type === 'list')
      for (const item of f.items ?? []) {
        const columns = numericColumns(f)
        // The item's own key is its first number, or its first choice when it has no number.
        const main = columns.find((c) => c.type === 'number') ?? columns[0]
        const cell = (c: ListColumn | undefined) => () =>
          c ? cellNumber(c, listCell(item, c, data[f.key])) : 0
        byKey.set(item.key, { field: f, part: 'value', cell: cell(main) })
        if (f.columns)
          for (const c of columns)
            byKey.set(cellName(item, c), { field: f, part: 'value', cell: cell(c) })
      }
  }
  const out: SheetNumbers = {}
  const visiting = new Set<string>()

  const resolve = (key: string): number => {
    if (key in out) return out[key]!
    const entry = byKey.get(key)
    if (!entry) return 0
    if (visiting.has(key)) throw new FormulaError(`Fórmulas em ciclo em @${key}`)
    visiting.add(key)
    let value = 0
    try {
      value = entry.cell ? entry.cell() : compute(entry.field, entry.part)
    } catch (error) {
      if (onError === 'throw') throw error
    }
    visiting.delete(key)
    out[key] = Number.isFinite(value) ? value : 0
    return out[key]!
  }

  const stored = (f: SheetField): FieldValue | undefined => data[f.key]
  const num = (v: unknown, fallback = 0) =>
    typeof v === 'number' && Number.isFinite(v) ? v : fallback

  const compute = (f: SheetField, part: 'value' | 'mod' | 'max'): number => {
    switch (f.type) {
      case 'number':
        return f.formula ? evaluateFormula(f.formula, resolve) : num(stored(f), f.default ?? 0)
      case 'attribute':
        if (part === 'mod')
          return f.mod ? Math.trunc(evaluateFormula(f.mod, resolve)) : resolve(f.key)
        return num(stored(f), f.default ?? 0)
      case 'resource': {
        const v = stored(f)
        const obj = resourceValue(v)
        if (part === 'max')
          return f.max ? Math.trunc(evaluateFormula(f.max, resolve)) : num(obj?.max)
        return num(obj?.value)
      }
      case 'checkboxes': {
        const v = stored(f)
        return Array.isArray(v) ? v.filter((x) => x === true).length : 0
      }
      case 'select': {
        return optionNumber(f.options, num(stored(f), 0))
      }
      default:
        return 0
    }
  }

  for (const key of byKey.keys()) resolve(key)
  return out
}

const optionNumber = (options: SelectOption[], index: number) =>
  options[index] ? (options[index].value ?? index) : 0

/** What formulas see of a cell. */
const cellNumber = (column: ListColumn, cell: ListCell): number =>
  typeof cell !== 'number'
    ? 0
    : column.type === 'select'
      ? optionNumber(column.options, cell)
      : cell

/** Where a cell is stored in the list's value. */
export const cellId = (item: ListItem, column: ListColumn) =>
  column.key === VALUE_COLUMN ? item.key : `${item.key}.${column.key}`

/** Whether a value fits in a column. */
function fitsColumn(column: ListColumn, v: unknown): v is ListCell {
  if (column.type === 'text') return typeof v === 'string' && v.length <= LIST_TEXT_MAX
  if (typeof v !== 'number' || !Number.isFinite(v)) return false
  return column.type === 'select'
    ? Number.isInteger(v) && v >= 0 && v < column.options.length
    : Math.abs(v) <= 1_000_000
}

/** What a cell starts with, as set by the sheet. */
export function cellDefault(item: ListItem, column: ListColumn): ListCell {
  const v = column.key === VALUE_COLUMN ? item.default : item.cells?.[column.key]
  return fitsColumn(column, v) ? v : column.type === 'text' ? '' : 0
}

/** A list's cells filled in so far (none when it still holds written lines). */
const storedCells = (value: FieldValue | undefined): Record<string, unknown> =>
  typeof value === 'object' && !Array.isArray(value) ? value : {}

/** What a cell shows: what the character has, or what it starts with. */
export function listCell(
  item: ListItem,
  column: ListColumn,
  value: FieldValue | undefined,
): ListCell {
  const v = storedCells(value)[cellId(item, column)]
  return fitsColumn(column, v) ? v : cellDefault(item, column)
}

/** The list's value with one cell changed (null: back to what it starts with). */
export function withCell(
  f: ListField,
  value: FieldValue | undefined,
  item: ListItem,
  column: ListColumn,
  cell: ListCell | null,
): Record<string, ListCell> {
  const stored = storedCells(value)
  const out: Record<string, ListCell> = {}
  // Leaves out what no longer fits, such as numbers in a column that became text.
  for (const i of f.items ?? [])
    for (const c of listColumns(f)) {
      const v = stored[cellId(i, c)]
      if (fitsColumn(c, v)) out[cellId(i, c)] = v
    }
  const id = cellId(item, column)
  if (cell === null) delete out[id]
  else out[id] = cell
  return out
}

/** A resource's stored value, or null while it has none. */
export const resourceValue = (value: FieldValue | undefined) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as { value: number; max?: number })
    : null

/** What is wrong with a roll template, or null: its formulas, then the dice (as if every field were 2). */
export function rollProblem(template: string): string | null {
  try {
    for (const formula of rollFormulas(template)) parseFormula(formula)
    return diceProblem(renderRoll(template, () => 2))
  } catch (error) {
    return error instanceof FormulaError ? error.message : 'Fórmula inválida'
  }
}

/** The dice expression of a roll field or attribute, or null when it is not valid dice. */
export function rollExpression(template: string, numbers: SheetNumbers): string | null {
  try {
    const expr = renderRoll(template, (k) => numbers[k] ?? 0)
    return parseDice(expr) ? expr : null
  } catch {
    return null
  }
}

/** Checks one value for a field; returns the cleaned value or null when invalid. */
export function cleanValue(field: SheetField, value: unknown): FieldValue | null {
  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? value.slice(0, 500) : null
    case 'longtext':
      return typeof value === 'string' ? value.slice(0, 5000) : null
    case 'image':
      return typeof value === 'string' && (value === '' || /^https:\/\/\S+$/.test(value))
        ? value
        : null
    case 'number':
    case 'attribute':
      return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1_000_000
        ? value
        : null
    case 'select':
      return typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 0 &&
        value < field.options.length
        ? value
        : null
    case 'checkboxes':
      return Array.isArray(value) &&
        value.length <= field.count &&
        value.every((v) => typeof v === 'boolean')
        ? (value as boolean[])
        : null
    case 'list':
      if (field.dynamic) return cleanRows(field, value)
      if (field.items) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
        const out: Record<string, ListCell> = {}
        // Only the cells the sheet has: those of removed items and columns are dropped.
        for (const item of field.items)
          for (const column of listColumns(field)) {
            const id = cellId(item, column)
            if (!Object.hasOwn(value, id)) continue
            const v = (value as Record<string, unknown>)[id]
            if (!fitsColumn(column, v)) return null
            out[id] = v
          }
        return out
      }
      return Array.isArray(value) &&
        value.length <= field.rows &&
        value.every((v) => typeof v === 'string' && v.length <= 200)
        ? (value as string[])
        : null
    case 'resource': {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
      const { value: v, max } = value as { value?: unknown; max?: unknown }
      const ok = (n: unknown) =>
        typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1_000_000
      if (!ok(v) || (max !== undefined && !ok(max))) return null
      return field.max
        ? { value: v as number }
        : { value: v as number, max: max as number | undefined }
    }
    default:
      return null
  }
}

/**
 * The data a new character starts with (defaults of the template). Never
 * throws: the editor draws it while a formula is still being typed.
 */
export function initialData(layout: SheetLayout): CharacterData {
  const data: CharacterData = {}
  for (const f of layout.fields) {
    if (
      (f.type === 'number' || f.type === 'attribute') &&
      f.default !== undefined &&
      !isComputed(f)
    ) {
      data[f.key] = f.default
    }
    if (f.type === 'text' && f.default) data[f.key] = f.default
  }
  // Resources whose max is computed start full, unless they count up.
  const numbers = evaluateSheet(layout, data, 'zero')
  for (const f of layout.fields) {
    if (f.type === 'resource' && f.max)
      data[f.key] = { value: f.startsEmpty ? 0 : (numbers[`${f.key}_max`] ?? 0) }
  }
  return data
}

export const characterStatusSchema = z.enum(['draft', 'pending', 'approved', 'returned'])
export type CharacterStatus = z.infer<typeof characterStatusSchema>
export const CHARACTER_STATUS_LABEL: Record<CharacterStatus, string> = {
  draft: 'Rascunho',
  pending: 'Aguardando o Mestre',
  approved: 'Aprovado',
  returned: 'Devolvido',
}

export const CHARACTER_NAME_MAX = 60
export const characterNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao personagem')
  .max(CHARACTER_NAME_MAX)

export const sheetSystemSchema = z.string().regex(/^[a-z0-9-]{2,32}$/)

// ── API shapes ───────────────────────────────────────────────────────────────

export type SheetOrigin = 'builtin' | 'blank' | 'pdf'

export interface SheetTemplate {
  id: string
  portalId: string
  /** A TableSystem id, or "custom". */
  system: string
  name: string
  layout: SheetLayout
  version: number
  updatedAt: string
  /** A ready-made sheet, one built from scratch, or one imported from a PDF. */
  origin: SheetOrigin
  /** Imported from a PDF: the review and the background (only for who may see it). */
  pdf: SheetPdfInfo | null
}

export type TableSheetState = 'draft' | 'published' | 'unpublished'

/** A template as attached to a mesa. */
export interface TableSheet {
  template: SheetTemplate
  state: TableSheetState
  publishedVersion: number | null
}

export interface TableSheetsResponse {
  sheets: TableSheet[]
}

export interface Character {
  id: string
  channelId: string
  templateId: string
  ownerId: string
  ownerName: string
  name: string
  portraitUrl: string | null
  data: CharacterData
  status: CharacterStatus
  reviewNote: string
  updatedAt: string
}

/** A character in lists (no data). */
export interface CharacterSummary extends Omit<Character, 'data'> {
  templateName: string
  system: string
  /** The seat bar (resource with `seat`), when the template has one. */
  seat: { label: string; value: number; max: number; color?: string } | null
  portal?: { id: string; name: string }
  table?: { name: string }
}

export interface CharactersResponse {
  characters: CharacterSummary[]
}

/** `GET /api/characters/<id>`: the character with its template. */
export interface CharacterResponse {
  character: Character
  template: SheetTemplate
  /** The caller may change Mestre-only fields and approve. */
  isMestre: boolean
}

export const characterPatchSchema = z.object({
  name: characterNameSchema.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  /**
   * The ids of the lines taken out of the inventories in `data`. Any other line
   * missing there stays: the Mestre gave it meanwhile. Apps up to 0.48 leave
   * this out, and for them a missing line was taken out.
   */
  removedRows: z.array(z.string().max(40)).max(INVENTORY_ROWS_MAX).optional(),
})

/** Characters a mesa holds, and how many of them a Jogador may make. */
export const CHARACTERS_PER_TABLE_MAX = 200
export const CHARACTERS_PER_PLAYER_MAX = 20

export const characterCreateSchema = z.object({
  templateId: z.string().uuid(),
  name: characterNameSchema,
  /** The Mestre makes it for this Jogador (themselves when absent). */
  ownerId: z.string().uuid().optional(),
})

/** `POST /api/characters/<id>/owner`: the Mestre hands the character to someone. */
export const characterOwnerSchema = z.object({ userId: z.string().uuid() })

/** `POST /api/tables/<cid>/sheets`: a ready-made sheet, or `custom` for a blank page. */
export const tableSheetAddSchema = z.object({ system: sheetSystemSchema })

export const tableSheetStateSchema = z.object({ state: z.enum(['published', 'unpublished']) })

export const SHEET_NAME_MAX = 60
export const templateSaveSchema = z.object({
  name: z.string().trim().min(1, 'Dê um nome à ficha').max(SHEET_NAME_MAX).optional(),
  layout: sheetLayoutSchema,
})

export const characterReviewSchema = z.object({
  action: z.enum(['approve', 'return']),
  note: z.string().trim().max(300).default(''),
})
