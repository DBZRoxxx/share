import { describe, expect, it } from 'vitest'
import { layoutProblem } from './sheet'
import {
  buildImportedLayout,
  importedSize,
  importResultSchema,
  slugKey,
  widgetsToNeighbors,
  type ImportField,
  type ImportResult,
  type PdfWidget,
} from './sheet-import'

const A4 = { width: 595.28, height: 841.89 }

const widget = (id: string, x: number, y: number, extra: Partial<PdfWidget> = {}): PdfWidget => ({
  id,
  page: 0,
  x,
  y,
  w: 60,
  h: 20,
  kind: 'text',
  name: id.toUpperCase(),
  ...extra,
})

const field = (over: Partial<ImportField>): ImportField => ({
  widgets: [],
  box: null,
  label: 'Campo',
  key: 'campo',
  type: 'text',
  formula: null,
  mod: null,
  roll: null,
  max: null,
  seat: false,
  options: [],
  rows: null,
  editableBy: 'owner',
  confidence: 0.95,
  note: '',
  ...over,
})

const result = (fields: ImportField[], extra: Partial<ImportResult> = {}): ImportResult => ({
  system: { name: 'Tormenta20', confidence: 0.9 },
  fields,
  skipped: [],
  formulas: [],
  ...extra,
})

describe('importedSize', () => {
  it('keeps A4 in millimetres', () => {
    expect(importedSize([A4])).toEqual({ w: 210, h: 297 })
  })
  it('fits huge and tiny pages within what a layout allows', () => {
    const big = importedSize([{ width: 3000, height: 2000 }])
    expect(Math.max(big.w, big.h)).toBeLessThanOrEqual(600)
    const small = importedSize([{ width: 200, height: 250 }])
    expect(Math.min(small.w, small.h)).toBeGreaterThanOrEqual(100)
  })
})

describe('slugKey', () => {
  it('makes a key formulas can use', () => {
    expect(slugKey('Força')).toBe('forca')
    expect(slugKey('Pontos de Vida')).toBe('pontos_de_vida')
    expect(slugKey('1º nível')).toBe('c_1o_nivel')
    expect(slugKey('***')).toBe('campo')
  })
})

describe('buildImportedLayout', () => {
  it('places form fields at their PDF position in mm', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 72, 144)],
      result([field({ widgets: ['w0'], key: 'nome', label: 'Nome' })]),
    )
    const f = out.layout.fields[0]!
    expect(f).toMatchObject({ key: 'nome', page: 0, x: 25.4, y: 50.8 })
    expect(f.w).toBeCloseTo(21.2, 0)
    expect(out.review[f.id]).toMatchObject({ status: 'confirmed', from: 'W0' })
    expect(layoutProblem(out.layout)).toBeNull()
  })

  it('makes repeated keys unique, derived names included', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 0, 0), widget('w1', 0, 40), widget('w2', 0, 80)],
      result([
        field({ widgets: ['w0'], key: 'for', type: 'attribute', mod: 'mod(@for)' }),
        field({ widgets: ['w1'], key: 'for_mod' }),
        field({ widgets: ['w2'], key: 'for' }),
      ]),
    )
    expect(out.layout.fields.map((f) => f.key)).toEqual(['for', 'for_mod_2', 'for_2'])
    expect(layoutProblem(out.layout)).toBeNull()
  })

  it('groups checkboxes of one field', () => {
    const boxes = ['w0', 'w1', 'w2'].map((id, i) =>
      widget(id, 100 + i * 12, 300, { kind: 'checkbox', w: 10, h: 10 }),
    )
    const out = buildImportedLayout(
      [A4],
      boxes,
      result([field({ widgets: ['w0', 'w1', 'w2'], key: 'morte', type: 'checkboxes' })]),
    )
    expect(out.layout.fields).toHaveLength(1)
    expect(out.layout.fields[0]).toMatchObject({ type: 'checkboxes', count: 3 })
  })

  it('takes out a formula that does not work and sends the field to review', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 0, 0), widget('w1', 0, 40)],
      result([
        field({ widgets: ['w0'], key: 'des', type: 'number' }),
        field({ widgets: ['w1'], key: 'defesa', type: 'number', formula: '10 + @destreza' }),
      ]),
    )
    const defesa = out.layout.fields.find((f) => f.key === 'defesa')!
    expect(defesa).not.toHaveProperty('formula')
    expect(out.review[defesa.id]!.status).toBe('review')
    expect(out.review[defesa.id]!.note).toContain('@destreza')
    expect(layoutProblem(out.layout)).toBeNull()
  })

  it('keeps working formulas and rolls on numbers', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 0, 0), widget('w1', 0, 40)],
      result([
        field({ widgets: ['w0'], key: 'des', type: 'number' }),
        field({
          widgets: ['w1'],
          key: 'acrobacia',
          type: 'number',
          formula: '@des + 2',
          roll: '1d20+{@acrobacia}',
        }),
      ]),
    )
    expect(out.layout.fields[1]).toMatchObject({ formula: '@des + 2', roll: '1d20+{@acrobacia}' })
    expect(layoutProblem(out.layout)).toBeNull()
  })

  it('sends low confidence and scanned boxes to review', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 0, 0)],
      result([
        field({ widgets: ['w0'], key: 'car', confidence: 0.6, note: 'Rótulo cortado.' }),
        field({ box: { page: 0, x: 10, y: 50, w: 20, h: 5 }, key: 'deslocamento' }),
      ]),
    )
    const [car, desl] = out.layout.fields
    expect(out.review[car!.id]).toMatchObject({ status: 'review', note: 'Rótulo cortado.' })
    expect(out.review[desl!.id]).toMatchObject({ status: 'review', from: 'imagem' })
    expect(desl).toMatchObject({ x: 21, y: 148.5 })
  })

  it('keeps form fields Claude did not explain, to review, unless skipped', () => {
    const out = buildImportedLayout(
      [A4],
      [
        widget('w0', 0, 0),
        widget('w1', 0, 40, { kind: 'checkbox', name: 'Treinado' }),
        widget('w2', 0, 80, { name: 'Logo' }),
      ],
      result([field({ widgets: ['w0'], key: 'nome' })], {
        skipped: [{ widget: 'w2', reason: 'decoração' }],
      }),
    )
    expect(out.layout.fields.map((f) => [f.key, f.type])).toEqual([
      ['nome', 'text'],
      ['treinado', 'checkboxes'],
    ])
    expect(out.review[out.layout.fields[1]!.id]!.status).toBe('review')
  })

  it('stops at the field limit and ignores boxes on pages that are not there', () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      field({ box: { page: 0, x: 1, y: 1, w: 5, h: 2 }, key: `c${i}` }),
    )
    many.push(field({ box: { page: 3, x: 1, y: 1, w: 5, h: 2 }, key: 'fora' }))
    const out = buildImportedLayout([A4], [], result(many))
    expect(out.layout.fields).toHaveLength(250)
    expect(out.layout.fields.some((f) => f.key === 'fora')).toBe(false)
  })

  it('turns a roll without expression and a select without options into text', () => {
    const out = buildImportedLayout(
      [A4],
      [widget('w0', 0, 0), widget('w1', 0, 40)],
      result([
        field({ widgets: ['w0'], key: 'ataque', type: 'roll' }),
        field({ widgets: ['w1'], key: 'classe', type: 'select' }),
      ]),
    )
    expect(out.layout.fields.map((f) => f.type)).toEqual(['text', 'text'])
    for (const f of out.layout.fields) expect(out.review[f.id]!.status).toBe('review')
  })
})

describe('widgetsToNeighbors', () => {
  it('finds the printed words next to a field', () => {
    const near = widgetsToNeighbors(
      [widget('w0', 100, 100)],
      [
        { page: 0, x: 100, y: 86, w: 30, h: 10, text: 'FOR' },
        { page: 0, x: 400, y: 700, w: 30, h: 10, text: 'longe' },
        { page: 1, x: 100, y: 86, w: 30, h: 10, text: 'outra página' },
      ],
    )
    expect(near.w0).toEqual(['FOR'])
  })
})

describe('importResultSchema', () => {
  it('accepts what Claude is asked to answer', () => {
    expect(importResultSchema.safeParse(result([field({})])).success).toBe(true)
    expect(importResultSchema.safeParse({ fields: [] }).success).toBe(false)
  })
})
