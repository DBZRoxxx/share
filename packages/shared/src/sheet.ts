import { z } from 'zod'
import { parseDice } from './dice'
import { hexColorSchema } from './live-layout'
import type { SheetPdfInfo } from './sheet-import'
import {
  evaluateFormula,
  FORMULA_MAX,
  FormulaError,
  formulaRefs,
  parseFormula,
  renderRoll,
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
const listItemSchema = z.object({
  key: keySchema,
  label: z.string().trim().max(60),
  /** The number until someone fills it (0 without it). */
  default: z.number().optional(),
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
    options: z
      .array(z.object({ label: z.string().trim().min(1).max(40), value: z.number().optional() }))
      .min(1)
      .max(20),
  }),
  z.object({
    ...base,
    type: z.literal('list'),
    /** Blank lines to write on, when the list has no `items`. */
    rows: z.number().int().min(1).max(LIST_ROWS_MAX),
    /** Named lines with a number each, which formulas see as `@<item key>`. */
    items: z.array(listItemSchema).min(1).max(LIST_ROWS_MAX).optional(),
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
  /** A list with items: the numbers by item key. */
  | Record<string, number>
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

/** The keys a field owns: its own and, for a list, those of its items. */
export const fieldKeys = (f: SheetField): string[] =>
  f.type === 'list' && f.items ? [f.key, ...f.items.map((i) => i.key)] : [f.key]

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
        for (const part of source.text.match(/\{([^{}]*)\}/g) ?? []) parseFormula(part.slice(1, -1))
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
 * when formulas depend on each other in a cycle.
 */
export function evaluateSheet(layout: SheetLayout, data: CharacterData): SheetNumbers {
  const byKey = new Map<
    string,
    { field: SheetField; part: 'value' | 'mod' | 'max'; item?: ListItem }
  >()
  for (const f of layout.fields) {
    byKey.set(f.key, { field: f, part: 'value' })
    if (f.type === 'attribute') byKey.set(`${f.key}_mod`, { field: f, part: 'mod' })
    if (f.type === 'resource') byKey.set(`${f.key}_max`, { field: f, part: 'max' })
    if (f.type === 'list')
      for (const item of f.items ?? []) byKey.set(item.key, { field: f, part: 'value', item })
  }
  const out: SheetNumbers = {}
  const visiting = new Set<string>()

  const resolve = (key: string): number => {
    if (key in out) return out[key]!
    const entry = byKey.get(key)
    if (!entry) return 0
    if (visiting.has(key)) throw new FormulaError(`Fórmulas em ciclo em @${key}`)
    visiting.add(key)
    const value = entry.item
      ? listNumber(entry.item, stored(entry.field))
      : compute(entry.field, entry.part)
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
        const obj = typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null
        if (part === 'max')
          return f.max ? Math.trunc(evaluateFormula(f.max, resolve)) : num(obj?.max)
        return num(obj?.value)
      }
      case 'checkboxes': {
        const v = stored(f)
        return Array.isArray(v) ? v.filter((x) => x === true).length : 0
      }
      case 'select': {
        const index = num(stored(f), 0)
        const option = f.options[index]
        return option ? (option.value ?? index) : 0
      }
      default:
        return 0
    }
  }

  for (const key of byKey.keys()) resolve(key)
  return out
}

/** The number of a list's item: what the character has, or its default. */
export function listNumber(item: ListItem, value: FieldValue | undefined): number {
  const n = listNumbers(value)[item.key]
  return typeof n === 'number' && Number.isFinite(n) ? n : (item.default ?? 0)
}

/** The stored numbers of a list with items (none when it still holds written lines). */
export const listNumbers = (value: FieldValue | undefined): Record<string, number> =>
  typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, number>) : {}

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
      if (field.items) {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
        const out: Record<string, number> = {}
        // Only the items the sheet has: numbers of removed ones are dropped.
        for (const { key } of field.items) {
          if (!Object.hasOwn(value, key)) continue
          const n = (value as Record<string, unknown>)[key]
          if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1_000_000) return null
          out[key] = n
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

/** The data a new character starts with (defaults of the template). */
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
  const numbers = evaluateSheet(layout, data)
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
})

export const characterCreateSchema = z.object({
  templateId: z.string().uuid(),
  name: characterNameSchema,
})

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
