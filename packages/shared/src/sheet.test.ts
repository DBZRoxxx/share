import { describe, expect, it } from 'vitest'
import { parseDice } from './dice'
import {
  cleanValue,
  evaluateSheet,
  initialData,
  layoutProblem,
  rollExpression,
  sheetLayoutSchema,
  type SheetField,
  type SheetLayout,
} from './sheet'
import { BUILTIN_SHEETS, blankSheet } from './sheets'
import { TABLE_SYSTEM_IDS } from './table'

const field = (f: Partial<SheetField> & Pick<SheetField, 'key' | 'type'>): SheetField =>
  ({
    id: f.key,
    label: f.key,
    page: 0,
    x: 10,
    y: 10,
    w: 20,
    h: 10,
    editableBy: 'owner',
    ...f,
  }) as SheetField

const sheet = (fields: SheetField[], pages = 1): SheetLayout => ({
  size: { w: 210, h: 297 },
  pages,
  fields,
})

describe('sheetLayoutSchema', () => {
  it('accepts a blank sheet', () => {
    expect(sheetLayoutSchema.safeParse(blankSheet()).success).toBe(true)
  })

  it('rejects repeated keys, bad pages, unknown refs and cycles', () => {
    const cases: SheetField[][] = [
      [field({ key: 'a', type: 'text' }), field({ key: 'a', type: 'text', id: 'b' })],
      [field({ key: 'a', type: 'text', page: 1 })],
      [field({ key: 'a', type: 'number', formula: '@b + 1' })],
      [
        field({ key: 'a', type: 'number', formula: '@b' }),
        field({ key: 'b', type: 'number', formula: '@a' }),
      ],
      [
        field({ key: 'a', type: 'roll', roll: '1d20+{@a +}' } as Partial<SheetField> & {
          key: string
          type: 'roll'
        }),
      ],
    ]
    for (const fields of cases) {
      expect(layoutProblem(sheet(fields))).not.toBeNull()
      expect(sheetLayoutSchema.safeParse(sheet(fields)).success).toBe(false)
    }
  })

  it('rejects bad keys', () => {
    expect(
      sheetLayoutSchema.safeParse(sheet([field({ key: 'Força', type: 'text' })])).success,
    ).toBe(false)
  })
})

describe('evaluateSheet', () => {
  const layout = sheet([
    field({ key: 'nivel', type: 'number', default: 1 }),
    field({ key: 'des', type: 'attribute', mod: 'mod(@des)', default: 10 } as never),
    field({ key: 'prof', type: 'number', formula: '2 + floor((@nivel - 1) / 4)' }),
    field({ key: 't_furt', type: 'checkboxes', count: 1 } as never),
    field({ key: 'furt', type: 'roll', roll: '1d20+{@des_mod + @t_furt * @prof}' } as never),
    field({
      key: 'tr',
      type: 'select',
      options: [
        { label: 'A', value: 0 },
        { label: 'B', value: 5 },
      ],
    } as never),
    field({ key: 'pv', type: 'resource', max: '10 + @des_mod' } as never),
  ])

  it('recomputes from data', () => {
    const n = evaluateSheet(layout, { nivel: 5, des: 16, t_furt: [true], tr: 1, pv: { value: 4 } })
    expect(n).toMatchObject({
      nivel: 5,
      des: 16,
      des_mod: 3,
      prof: 3,
      t_furt: 1,
      tr: 5,
      pv: 4,
      pv_max: 13,
    })
    expect(rollExpression('1d20+{@des_mod + @t_furt * @prof}', n)).toBe('1d20+6')
  })

  it('uses defaults and starts computed resources full', () => {
    const data = initialData(layout)
    expect(data).toMatchObject({ nivel: 1, des: 10, pv: { value: 10 } })
    expect(evaluateSheet(layout, data).des_mod).toBe(0)
  })
})

describe('cleanValue', () => {
  it('checks the type of each field', () => {
    expect(cleanValue(field({ key: 'a', type: 'number' }), 3)).toBe(3)
    expect(cleanValue(field({ key: 'a', type: 'number' }), '3')).toBeNull()
    expect(
      cleanValue(field({ key: 'a', type: 'checkboxes', count: 2 } as never), [true, false, true]),
    ).toBeNull()
    expect(cleanValue(field({ key: 'a', type: 'image' }), 'javascript:alert(1)')).toBeNull()
    expect(
      cleanValue(field({ key: 'a', type: 'resource', max: '5' } as never), { value: 2, max: 99 }),
    ).toEqual({ value: 2 })
    expect(cleanValue(field({ key: 'a', type: 'title' }), 'x')).toBeNull()
  })
})

describe('built-in sheets', () => {
  it('belongs to systems a mesa can choose', () => {
    for (const id of Object.keys(BUILTIN_SHEETS)) expect(TABLE_SYSTEM_IDS).toContain(id)
  })

  for (const [system, { build }] of Object.entries(BUILTIN_SHEETS)) {
    describe(system, () => {
      const layout = build()

      it('validates', () => {
        const parsed = sheetLayoutSchema.safeParse(layout)
        expect(parsed.error?.issues[0]?.message ?? null).toBeNull()
      })

      it('stays inside the page', () => {
        for (const f of layout.fields) {
          expect(f.x + f.w, f.key).toBeLessThanOrEqual(layout.size.w)
          expect(f.y + f.h, f.key).toBeLessThanOrEqual(layout.size.h)
        }
      })

      it('makes valid dice from every roll, fresh and maxed out', () => {
        const fresh = evaluateSheet(layout, initialData(layout))
        const high: Record<string, number> = {}
        for (const f of layout.fields)
          if (f.type === 'number' || f.type === 'attribute') high[f.key] = 20
        const maxed = evaluateSheet(layout, { ...initialData(layout), ...high })
        for (const f of layout.fields) {
          const template = f.type === 'roll' ? f.roll : f.type === 'attribute' ? f.roll : undefined
          if (!template) continue
          for (const numbers of [fresh, maxed]) {
            const expr = rollExpression(template, numbers)
            expect(expr, `${f.key}: ${template}`).not.toBeNull()
            expect(parseDice(expr!)).not.toBeNull()
          }
        }
      })

      it('has a seat resource', () => {
        expect(layout.fields.filter((f) => f.type === 'resource' && f.seat)).toHaveLength(1)
      })
    })
  }
})
