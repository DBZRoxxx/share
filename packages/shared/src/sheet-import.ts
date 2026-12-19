import { z } from 'zod'
import {
  evaluateSheet,
  fieldFormulaProblem,
  FIELD_TYPES,
  KEY_PATTERN,
  SHEET_FIELDS_MAX,
  SHEET_PAGES_MAX,
  sheetFieldSchema,
  sheetKeys,
  templateSaveSchema,
  type SheetField,
  type SheetLayout,
} from './sheet'

/**
 * Turning a character sheet PDF into a template (Fase 7). The app reads the
 * PDF on the computer (pages as images, form fields, printed words); the
 * server asks Claude what each field is; `buildImportedLayout` places the
 * answer on the sheet in millimetres and marks what a person should review.
 *
 * Coordinates from the app are PDF points (1/72 inch) with the origin at the
 * top left of the page, y going down.
 */

export const PDF_MAX_BYTES = 32 * 1024 * 1024
/** One page image (JPEG) in the private Blob store. */
export const PDF_PAGE_IMAGE_MAX_BYTES = 4 * 1024 * 1024
export const PDF_WIDGETS_MAX = 600
export const PDF_LABELS_MAX = 3000
/** Below this, Claude's guess goes to "para revisar". */
export const REVIEW_CONFIDENCE = 0.8

const MM_PER_PT = 25.4 / 72
const num = z.number().finite()

export const pdfPageSchema = z.object({
  width: num.positive().max(5000),
  height: num.positive().max(5000),
  /** The page image in the private store (`sheet-imports/<id>/p<n>…`). */
  image: z.string().min(1).max(300),
})
export type PdfPage = z.infer<typeof pdfPageSchema>

export const PDF_WIDGET_KINDS = ['text', 'multiline', 'checkbox', 'radio', 'choice'] as const
export type PdfWidgetKind = (typeof PDF_WIDGET_KINDS)[number]

/** A form field on the PDF (an AcroForm widget). */
export const pdfWidgetSchema = z.object({
  /** Given by the app: `w0`, `w1`… */
  id: z.string().regex(/^w\d{1,4}$/),
  page: z
    .number()
    .int()
    .min(0)
    .max(SHEET_PAGES_MAX - 1),
  x: num.min(0),
  y: num.min(0),
  w: num.positive(),
  h: num.positive(),
  kind: z.enum(PDF_WIDGET_KINDS),
  /** The field's name inside the PDF ("Text12", "FOR", "Pericia.Acrobacia"). */
  name: z.string().max(120),
  options: z.array(z.string().max(60)).max(40).optional(),
})
export type PdfWidget = z.infer<typeof pdfWidgetSchema>

/** A run of printed text on a page. */
export const pdfLabelSchema = z.object({
  page: z
    .number()
    .int()
    .min(0)
    .max(SHEET_PAGES_MAX - 1),
  x: num,
  y: num,
  w: num.min(0),
  h: num.min(0),
  text: z.string().max(120),
})
export type PdfLabel = z.infer<typeof pdfLabelSchema>

export const IMPORT_MODES = ['faithful', 'clean'] as const
export type ImportMode = (typeof IMPORT_MODES)[number]

/** `POST /api/tables/<cid>/sheets/import`. */
export const sheetImportRequestSchema = z.object({
  importId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(120),
  /** `faithful`: the PDF stays behind the fields. `clean`: Tavernly's own look. */
  mode: z.enum(IMPORT_MODES),
  /** The Mestre states they may use this file. */
  declared: z.literal(true, { error: 'Confirme que você pode usar este arquivo.' }),
  pages: z.array(pdfPageSchema).min(1).max(SHEET_PAGES_MAX),
  widgets: z.array(pdfWidgetSchema).max(PDF_WIDGETS_MAX),
  labels: z.array(pdfLabelSchema).max(PDF_LABELS_MAX),
})
export type SheetImportRequest = z.infer<typeof sheetImportRequestSchema>

/** One line of the import's NDJSON progress. */
export type SheetImportEvent =
  | { step: 'ai'; fields: number }
  | { step: 'build' }
  | { step: 'done'; templateId: string }
  | { step: 'error'; error: string }

// ── What Claude answers (structured output) ──────────────────────────────────

/** Field types Claude may choose (everything but a decorative title). */
export const IMPORT_FIELD_TYPES = FIELD_TYPES.filter((t) => t !== 'title') as Exclude<
  (typeof FIELD_TYPES)[number],
  'title'
>[]

export const importFieldSchema = z.object({
  /** The form fields this sheet field takes (a row of checkboxes can be several). */
  widgets: z.array(z.string()),
  /** Without form fields (a scanned page): where it is, in % of the page. */
  box: z
    .object({ page: z.number().int(), x: z.number(), y: z.number(), w: z.number(), h: z.number() })
    .nullable(),
  label: z.string(),
  key: z.string(),
  type: z.enum(IMPORT_FIELD_TYPES as [string, ...string[]]),
  /** `number`: computed value. */
  formula: z.string().nullable(),
  /** `attribute`: the modifier. */
  mod: z.string().nullable(),
  /** `attribute`, `number` or `roll`: what clicking rolls, with `{…}` formulas. */
  roll: z.string().nullable(),
  /** `resource`: computed maximum. */
  max: z.string().nullable(),
  /** `resource`: the life bar on the seat at the mesa. */
  seat: z.boolean(),
  /** `select`. */
  options: z.array(z.string()),
  /** `list`. */
  rows: z.number().int().nullable(),
  editableBy: z.enum(['owner', 'mestre']),
  /** 0 to 1: how sure Claude is of the name and type. */
  confidence: z.number(),
  /** Why it is unsure (empty when sure), in Portuguese. */
  note: z.string(),
})
export type ImportField = z.infer<typeof importFieldSchema>

export const importResultSchema = z.object({
  system: z.object({ name: z.string(), confidence: z.number() }),
  fields: z.array(importFieldSchema),
  /** Form fields left out on purpose (duplicates, decoration), with why. */
  skipped: z.array(z.object({ widget: z.string(), reason: z.string() })),
  /** Formulas found: printed on the PDF (`pdf`) or inferred (`ai`). */
  formulas: z.array(
    z.object({ expr: z.string(), source: z.enum(['pdf', 'ai']), note: z.string() }),
  ),
})
export type ImportResult = z.infer<typeof importResultSchema>

// ── What the template keeps about the import ─────────────────────────────────

export interface FieldReview {
  /** Where it came from: the PDF field names, or "imagem" for a scanned page. */
  from: string
  confidence: number
  note: string
  status: 'confirmed' | 'review'
}

export interface FoundFormula {
  expr: string
  source: 'pdf' | 'ai'
  note: string
}

export interface SheetPdfInfo {
  fileName: string
  /** Page images kept as the background. */
  pages: number
  /** Ficha fiel: the PDF stays behind the fields. */
  background: boolean
  /** The system Claude recognised ("Tormenta20"). */
  system: string
  review: Record<string, FieldReview>
  /** Fields the Mestre ignored in the review, kept to bring back. */
  ignored: SheetField[]
  formulas: FoundFormula[]
}

const reviewSchema = z.object({
  // Cut rather than refused: older imports joined every PDF field name here.
  from: z.string().transform((v) => v.slice(0, 200)),
  confidence: z.number().min(0).max(1),
  note: z.string().transform((v) => v.slice(0, 400)),
  status: z.enum(['confirmed', 'review']),
})

/** What the review screen saves with the layout. */
export const sheetReviewSaveSchema = z.object({
  review: z.record(z.string(), reviewSchema),
  ignored: z.array(sheetFieldSchema).max(SHEET_FIELDS_MAX),
  /** Ficha fiel (the PDF behind the fields for players) or limpa. */
  background: z.boolean(),
})
export type SheetReviewSave = z.infer<typeof sheetReviewSaveSchema>

/** `PUT /api/sheets/<id>`: the layout and, for an imported sheet, its review. */
export const templateImportSaveSchema = templateSaveSchema.extend({
  review: sheetReviewSaveSchema.optional(),
})

/** `GET /api/sheets/<id>/backgrounds`: short-lived URLs of the page images. */
export interface SheetBackgroundsResponse {
  urls: string[]
  expiresAt: number
}

// ── Building the layout ──────────────────────────────────────────────────────

/** A key that formulas can use, from whatever Claude or the PDF called it. */
export function slugKey(raw: string): string {
  let key = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  if (!key) return 'campo'
  if (!/^[a-z]/.test(key)) key = `c_${key}`
  key = key.slice(0, 32).replace(/_$/, '')
  return KEY_PATTERN.test(key) ? key : 'campo'
}

/** `key`, or `key_2`, `key_3`… when taken (derived `_mod`/`_max` names count). */
function uniqueKey(key: string, taken: Set<string>): string {
  const free = (k: string) => !taken.has(k) && !taken.has(`${k}_mod`) && !taken.has(`${k}_max`)
  if (free(key)) return key
  for (let n = 2; ; n++) {
    const suffix = `_${n}`
    const candidate = key.slice(0, 32 - suffix.length) + suffix
    if (free(candidate)) return candidate
  }
}

interface Box {
  page: number
  x: number
  y: number
  w: number
  h: number
}

/** The page size of the template: the first page, kept within what a layout allows. */
export function importedSize(pages: { width: number; height: number }[]): { w: number; h: number } {
  const first = pages[0]!
  let w = first.width * MM_PER_PT
  let h = first.height * MM_PER_PT
  const big = Math.max(w, h)
  if (big > 600) {
    w = (w * 600) / big
    h = (h * 600) / big
  }
  const small = Math.min(w, h)
  if (small < 100) {
    const k = Math.min(100 / small, 600 / Math.max(w, h))
    w *= k
    h *= k
  }
  return { w: round(Math.min(600, Math.max(100, w))), h: round(Math.min(600, Math.max(100, h))) }
}

const round = (n: number) => Math.round(n * 10) / 10

/** A box in points on its page, in mm on the template (each page stretched to the size). */
function toMm(
  box: Box,
  pages: { width: number; height: number }[],
  size: { w: number; h: number },
) {
  const page = pages[box.page]!
  const sx = size.w / page.width
  const sy = size.h / page.height
  const x = Math.max(0, Math.min(size.w - 3, box.x * sx))
  const y = Math.max(0, Math.min(size.h - 3, box.y * sy))
  return {
    page: box.page,
    x: round(x),
    y: round(y),
    w: round(Math.max(3, Math.min(size.w - x, box.w * sx))),
    h: round(Math.max(3, Math.min(size.h - y, box.h * sy))),
  }
}

/** The box around several widgets (all on the first one's page). */
function unionBox(widgets: PdfWidget[]): Box {
  const page = widgets[0]!.page
  const on = widgets.filter((w) => w.page === page)
  const x = Math.min(...on.map((w) => w.x))
  const y = Math.min(...on.map((w) => w.y))
  return {
    page,
    x,
    y,
    w: Math.max(...on.map((w) => w.x + w.w)) - x,
    h: Math.max(...on.map((w) => w.y + w.h)) - y,
  }
}

/** For each form field, the printed words around it: what Claude reads to name it. */
export function widgetsToNeighbors(
  widgets: PdfWidget[],
  labels: PdfLabel[],
  limit = 4,
): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const w of widgets) {
    const cx = w.x + w.w / 2
    const cy = w.y + w.h / 2
    out[w.id] = labels
      .filter((l) => l.page === w.page && l.text.trim())
      .map((l) => {
        // Distance between the boxes (0 when they touch), favouring text above and to the left.
        const dx = Math.max(0, l.x - (w.x + w.w), w.x - (l.x + l.w))
        const dy = Math.max(0, l.y - (w.y + w.h), w.y - (l.y + l.h))
        const below = l.y > cy ? 1.3 : 1
        const right = l.x > cx ? 1.2 : 1
        return { text: l.text.trim(), d: Math.hypot(dx * right, dy * below) }
      })
      .filter((l) => l.d < 60)
      .sort((a, b) => a.d - b.d)
      .slice(0, limit)
      .map((l) => l.text)
  }
  return out
}

export interface ImportedSheet {
  layout: SheetLayout
  review: Record<string, FieldReview>
  formulas: FoundFormula[]
  system: string
}

const clip = (s: string, n: number) => s.trim().slice(0, n)

/** "Text12", "Text12, Text13" or "Text12, Text13, Text14 e mais 18": where a field came from. */
function fieldNames(widgets: PdfWidget[]): string {
  const names = widgets.map((w) => w.name || w.id)
  const shown = names.slice(0, 3).join(', ')
  return clip(names.length > 3 ? `${shown} e mais ${names.length - 3}` : shown, 200)
}

/**
 * Claude's answer placed on the sheet. Positions come from the PDF's form
 * fields when there are any (exact), else from Claude's boxes (approximate).
 * Anything Claude was unsure of, formulas that do not work and form fields it
 * left unexplained go to review; nothing is lost.
 */
export function buildImportedLayout(
  pages: { width: number; height: number }[],
  widgets: PdfWidget[],
  result: ImportResult,
): ImportedSheet {
  const size = importedSize(pages)
  const byId = new Map(widgets.map((w) => [w.id, w]))
  const used = new Set<string>()
  const taken = new Set<string>()
  const fields: SheetField[] = []
  const review: Record<string, FieldReview> = {}

  const add = (field: Record<string, unknown>, meta: FieldReview) => {
    if (fields.length >= SHEET_FIELDS_MAX) return
    const parsed = sheetFieldSchema.safeParse(field)
    if (!parsed.success) return
    const f = parsed.data
    taken.add(f.key)
    if (f.type === 'attribute') taken.add(`${f.key}_mod`)
    if (f.type === 'resource') taken.add(`${f.key}_max`)
    fields.push(f)
    review[f.id] = meta
  }

  for (const r of result.fields) {
    const own = r.widgets
      .map((id) => byId.get(id))
      .filter((w): w is PdfWidget => !!w && !used.has(w.id))
    let box: Box | null = null
    let from = 'imagem'
    if (own.length) {
      box = unionBox(own)
      from = fieldNames(own)
    } else if (r.box && r.box.page >= 0 && r.box.page < pages.length) {
      const page = pages[r.box.page]!
      box = {
        page: r.box.page,
        x: (Math.max(0, Math.min(100, r.box.x)) / 100) * page.width,
        y: (Math.max(0, Math.min(100, r.box.y)) / 100) * page.height,
        w: (Math.max(0.5, Math.min(100, r.box.w)) / 100) * page.width,
        h: (Math.max(0.5, Math.min(100, r.box.h)) / 100) * page.height,
      }
    }
    if (!box) continue
    for (const w of own) used.add(w.id)
    const place = toMm(box, pages, size)
    const label = clip(r.label, 60)
    const key = uniqueKey(slugKey(r.key || r.label || 'campo'), taken)
    const notes: string[] = r.note.trim() ? [clip(r.note, 300)] : []
    let downgraded = false
    const field: Record<string, unknown> = {
      id: `imp${fields.length}`,
      key,
      label,
      editableBy: r.editableBy,
      ...place,
      type: r.type,
    }
    switch (r.type) {
      case 'number':
        if (r.formula) field.formula = clip(r.formula, 200)
        if (r.roll) field.roll = clip(r.roll, 200)
        break
      case 'attribute':
        if (r.mod) field.mod = clip(r.mod, 200)
        if (r.roll) field.roll = clip(r.roll, 200)
        break
      case 'resource':
        if (r.max) field.max = clip(r.max, 200)
        if (r.seat) field.seat = true
        break
      case 'roll':
        if (!r.roll) {
          field.type = 'text'
          downgraded = true
          notes.push('Era uma rolagem sem expressão; ficou como texto.')
        } else field.roll = clip(r.roll, 200)
        break
      case 'checkboxes':
        field.count = Math.max(1, Math.min(20, own.length || 1))
        break
      case 'select': {
        const options = (r.options.length ? r.options : (own[0]?.options ?? []))
          .map((o) => clip(o, 40))
          .filter(Boolean)
          .slice(0, 20)
        if (options.length) field.options = options.map((label) => ({ label }))
        else {
          field.type = 'text'
          downgraded = true
          notes.push('Escolha sem opções; ficou como texto.')
        }
        break
      }
      case 'list':
        field.rows = Math.max(1, Math.min(40, r.rows ?? (Math.round(place.h / 6) || 1)))
        break
    }
    const confidence = Math.max(0, Math.min(1, r.confidence))
    add(field, {
      from,
      confidence,
      note: notes.join(' '),
      status:
        confidence >= REVIEW_CONFIDENCE && own.length > 0 && !downgraded ? 'confirmed' : 'review',
    })
  }

  // Form fields Claude neither used nor skipped: kept as plain fields, to review.
  const skipped = new Set(result.skipped.map((s) => s.widget))
  for (const w of widgets) {
    if (used.has(w.id) || skipped.has(w.id) || w.page >= pages.length) continue
    used.add(w.id)
    const type =
      w.kind === 'checkbox' || w.kind === 'radio'
        ? 'checkboxes'
        : w.kind === 'multiline'
          ? 'longtext'
          : w.kind === 'choice' && w.options?.length
            ? 'select'
            : 'text'
    add(
      {
        id: `imp${fields.length}`,
        key: uniqueKey(slugKey(w.name || 'campo'), taken),
        label: clip(w.name, 60),
        type,
        ...(type === 'checkboxes' ? { count: 1 } : {}),
        ...(type === 'select'
          ? { options: w.options!.slice(0, 20).map((o) => ({ label: clip(o, 40) || '?' })) }
          : {}),
        ...toMm(w, pages, size),
      },
      {
        from: w.name || w.id,
        confidence: 0,
        note: 'O Claude não explicou este campo do PDF. Dê um nome ou ignore.',
        status: 'review',
      },
    )
  }

  // Formulas that do not work leave their field (which goes to review).
  for (let pass = 0; pass < 3; pass++) {
    const keys = sheetKeys(fields)
    let changed = false
    for (let i = 0; i < fields.length; i++) {
      const problem = fieldFormulaProblem(fields[i]!, keys)
      if (!problem) continue
      fields[i] = withoutFormulas(fields[i]!)
      const meta = review[fields[i]!.id]!
      meta.status = 'review'
      meta.note = clip(
        [meta.note, `A fórmula não funcionou (${problem}); foi tirada.`].filter(Boolean).join(' '),
        400,
      )
      changed = true
    }
    if (!changed) break
  }
  const layout: SheetLayout = { size, pages: pages.length, fields }
  try {
    evaluateSheet(layout, {})
  } catch {
    // A cycle: computed numbers lose their formulas.
    layout.fields = fields.map((f) => {
      if (f.type !== 'number' || !f.formula) return f
      const meta = review[f.id]!
      meta.status = 'review'
      meta.note = clip(`${meta.note} As fórmulas formavam um ciclo; esta foi tirada.`, 400)
      return withoutFormulas(f)
    })
  }

  return {
    layout,
    review,
    system: clip(result.system.name, 60),
    formulas: result.formulas
      .slice(0, 40)
      .map((f) => ({ expr: clip(f.expr, 200), source: f.source, note: clip(f.note, 200) }))
      .filter((f) => f.expr),
  }
}

function withoutFormulas(f: SheetField): SheetField {
  switch (f.type) {
    case 'number': {
      const { formula: _f, roll: _r, ...rest } = f
      return rest
    }
    case 'attribute': {
      const { mod: _m, roll: _r, ...rest } = f
      return rest
    }
    case 'resource': {
      const { max: _m, ...rest } = f
      return rest
    }
    case 'roll': {
      const { roll: _r, type: _t, ...rest } = f
      return { ...rest, type: 'text' }
    }
    default:
      return f
  }
}
