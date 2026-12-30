import { describe, expect, it } from 'vitest'
import { parseDice } from './dice'
import {
  cleanValue,
  evaluateSheet,
  initialData,
  listCell,
  listItems,
  listRows,
  layoutProblem,
  rollExpression,
  sheetLayoutSchema,
  sortedRows,
  withCell,
  type ListColumn,
  type ListRow,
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

  it('keeps the bar options of a resource and rejects a bad color', () => {
    const frio = (color: string) =>
      sheet([
        field({ key: 'frio', type: 'resource', max: '10', startsEmpty: true, color } as never),
      ])
    expect(sheetLayoutSchema.parse(frio('#3fa7c6')).fields[0]).toMatchObject({
      color: '#3fa7c6',
      startsEmpty: true,
    })
    expect(sheetLayoutSchema.safeParse(frio('red')).success).toBe(false)
  })

  it('takes text sizes from 10 to 64 px and the names of older sheets', () => {
    const ok = (size: unknown) =>
      sheetLayoutSchema.safeParse(sheet([field({ key: 'a', type: 'text', size } as never)])).success
    for (const size of [10, 64, 'sm', 'md', 'lg', undefined]) expect(ok(size)).toBe(true)
    for (const size of [9, 65, 12.5, 'xl']) expect(ok(size)).toBe(false)
  })

  it('keeps the items of a list, each with a key of its own', () => {
    const list = (...keys: string[]) =>
      field({
        key: 'pericias',
        type: 'list',
        rows: 4,
        items: keys.map((key) => ({ key, label: key })),
      } as never)
    expect(sheetLayoutSchema.parse(sheet([list('luta', 'mira')])).fields[0]).toMatchObject({
      items: [{ key: 'luta' }, { key: 'mira' }],
    })
    expect(layoutProblem(sheet([list('luta', 'luta')]))).toBe('Chave repetida: luta')
    expect(layoutProblem(sheet([list('pericias')]))).toBe('Chave repetida: pericias')
    expect(layoutProblem(sheet([list('luta'), field({ key: 'luta', type: 'text' })]))).toBe(
      'Chave repetida: luta',
    )
  })

  it('shows the items of a sorted list by name, leaving their order alone', () => {
    const labels = ['mira', 'Ócio', '', 'Luta 10', 'atletismo', 'Luta 2', 'Ofício', 'Água']
    const list = (sorted?: boolean) =>
      field({
        key: 'l',
        type: 'list',
        rows: 4,
        sorted,
        items: labels.map((label, i) => ({ key: `k${i}`, label })),
      } as never) as Extract<SheetField, { type: 'list' }>
    const parsed = sheetLayoutSchema.parse(sheet([list(true)])).fields[0] as ReturnType<typeof list>
    expect(listItems(parsed).map((i) => i.label)).toEqual([
      'Água',
      'atletismo',
      'Luta 2',
      'Luta 10',
      'mira',
      'Ócio',
      'Ofício',
      '',
    ])
    expect(parsed.items!.map((i) => i.label)).toEqual(labels)
    expect(listItems(list()).map((i) => i.label)).toEqual(labels)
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

  it('gives formulas the number of each list item', () => {
    const skills = sheet([
      field({
        key: 'pericias',
        type: 'list',
        rows: 4,
        items: [
          { key: 'luta', label: 'Luta' },
          { key: 'mira', label: 'Mira', default: 2 },
        ],
      } as never),
      field({ key: 'total', type: 'number', formula: '@luta + @mira' }),
    ])
    expect(layoutProblem(skills)).toBeNull()
    expect(evaluateSheet(skills, {})).toMatchObject({ luta: 0, mira: 2, total: 2 })
    expect(evaluateSheet(skills, { pericias: { luta: 5, mira: 0 } }).total).toBe(5)
    // Lines written before the list had items.
    expect(evaluateSheet(skills, { pericias: ['Espada'] }).total).toBe(2)
  })

  it('gives formulas the numbers and choices of list columns', () => {
    const item = { key: 'teste', label: 'Teste', default: 5, cells: { nivel: 1, nota: 'oi' } }
    const list = field({
      key: 'pericias',
      type: 'list',
      rows: 4,
      nameLabel: 'Nome',
      items: [item],
      columns: [
        { key: 'nota', label: 'Nota', type: 'text' },
        {
          key: 'nivel',
          label: 'Nível',
          type: 'select',
          options: [{ label: 'Destreinado' }, { label: 'Treinado', value: 5 }],
        },
        { key: 'valor', label: 'Valor', type: 'number' },
      ],
    } as never)
    const total = (formula: string) =>
      sheet([list, field({ key: 'total', type: 'number', formula })])
    const skills = total('@teste_valor + @teste_nivel')
    expect(sheetLayoutSchema.parse(skills).fields[0]).toEqual(list)
    expect(evaluateSheet(skills, {})).toMatchObject({ teste: 5, teste_nivel: 5, total: 10 })
    // The numbers saved before the list had columns are the `valor` column.
    expect(evaluateSheet(skills, { pericias: { teste: 2, 'teste.nivel': 0 } })).toMatchObject({
      teste: 2,
      total: 2,
    })
    expect(layoutProblem(total('@teste_nota'))).toContain('não existe')
    expect(layoutProblem(sheet([list, field({ key: 'teste_nivel', type: 'text' })]))).toBe(
      'Chave repetida: teste_nivel',
    )
  })

  it('survives formulas still being typed, which count as 0', () => {
    const others = [
      field({ key: 'des', type: 'attribute', mod: 'mod(@des)', default: 16 } as never),
      field({ key: 'def', type: 'number', formula: '10 + @des_mod' }),
    ]
    const broken = ['10 +', 'mod(', '@', '@x_max'].flatMap((text) => [
      field({ key: 'x', type: 'resource', max: text } as never),
      field({ key: 'x', type: 'number', formula: text === '@x_max' ? '@x' : text }),
      field({ key: 'x', type: 'attribute', mod: text === '@x_max' ? '@x_mod' : text } as never),
    ])
    for (const x of broken) {
      const layout = sheet([x, ...others])
      expect(layoutProblem(layout)).not.toBeNull()
      expect(() => evaluateSheet(layout, {})).toThrow()
      const numbers = evaluateSheet(layout, initialData(layout), 'zero')
      expect(numbers).toMatchObject({ x: 0, des_mod: 3, def: 13 })
    }
  })

  it('starts a resource that counts up at 0', () => {
    const frio = sheet([
      field({ key: 'frio', type: 'resource', max: '10', startsEmpty: true } as never),
    ])
    expect(initialData(frio)).toEqual({ frio: { value: 0 } })
    expect(evaluateSheet(frio, initialData(frio))).toMatchObject({ frio: 0, frio_max: 10 })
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

  it('checks the numbers of a list with items', () => {
    const list = field({
      key: 'a',
      type: 'list',
      rows: 4,
      items: [{ key: 'luta', label: 'Luta' }],
    } as never)
    expect(cleanValue(list, { luta: 3, gone: 9 })).toEqual({ luta: 3 })
    expect(cleanValue(list, {})).toEqual({})
    expect(cleanValue(list, { luta: '3' })).toBeNull()
    expect(cleanValue(list, ['x'])).toBeNull()
    expect(cleanValue(list, null)).toBeNull()
  })

  it('checks each cell of a list by its column', () => {
    const columns: ListColumn[] = [
      { key: 'valor', label: 'Valor', type: 'number' },
      { key: 'nivel', label: 'Nível', type: 'select', options: [{ label: 'A' }, { label: 'B' }] },
      { key: 'nota', label: 'Nota', type: 'text' },
    ]
    const item = { key: 'luta', label: 'Luta' }
    const list = field({
      key: 'a',
      type: 'list',
      rows: 4,
      items: [item],
      columns,
    } as never) as Extract<SheetField, { type: 'list' }>
    const full = { luta: 3, 'luta.nivel': 1, 'luta.nota': 'x' }
    expect(cleanValue(list, { ...full, 'luta.gone': 1 })).toEqual(full)
    expect(cleanValue(list, { 'luta.nivel': 2 })).toBeNull()
    expect(cleanValue(list, { 'luta.nivel': 'B' })).toBeNull()
    expect(cleanValue(list, { 'luta.nota': 1 })).toBeNull()
    expect(cleanValue(list, { luta: 'x' })).toBeNull()

    // A change leaves out cells that stopped fitting, so the server takes it.
    const stale = { luta: 3, 'luta.nivel': 7, 'luta.nota': 4 }
    const next = withCell(list, stale, item, columns[2]!, 'novo')
    expect(next).toEqual({ luta: 3, 'luta.nota': 'novo' })
    expect(cleanValue(list, next)).toEqual(next)
    expect(withCell(list, full, item, columns[0]!, null)).toEqual({
      'luta.nivel': 1,
      'luta.nota': 'x',
    })
    expect(listCell(item, columns[1]!, stale)).toBe(0)
  })
})

describe('dynamic lists', () => {
  const list = field({
    key: 'equips',
    type: 'list',
    rows: 4,
    dynamic: true,
    nameLabel: 'Nome',
    columns: [
      { key: 'dano', label: 'Dano', type: 'number' },
      {
        key: 'atributo',
        label: 'Atributo',
        type: 'select',
        options: [{ label: 'Força' }, { label: 'Precisão', value: 3 }],
      },
      { key: 'nota', label: 'Nota', type: 'text' },
    ],
  } as never) as Extract<SheetField, { type: 'list' }>
  const rows: ListRow[] = [
    { id: 'a', name: 'Espada', cells: { dano: 5, atributo: 1, nota: 'velha' } },
    { id: 'b', name: 'Arco', cells: { dano: 2 } },
  ]

  it('adds up each column for formulas', () => {
    const layout = sheet([
      list,
      field({ key: 'total', type: 'number', formula: '@equips_dano + @equips_atributo' }),
    ])
    expect(sheetLayoutSchema.parse(layout).fields[0]).toEqual(list)
    expect(evaluateSheet(layout, {}).total).toBe(0)
    expect(evaluateSheet(layout, { equips: rows })).toMatchObject({ equips_dano: 7, total: 10 })
    expect(layoutProblem(sheet([list, field({ key: 'equips_dano', type: 'text' })]))).toBe(
      'Chave repetida: equips_dano',
    )
  })

  it('checks the lines a player sends', () => {
    expect(cleanValue(list, rows)).toEqual(rows)
    expect(cleanValue(list, [])).toEqual([])
    expect(cleanValue(list, [{ ...rows[0], extra: 1, cells: { dano: 1, gone: 2 } }])).toEqual([
      { id: 'a', name: 'Espada', cells: { dano: 1 } },
    ])
    const bad: unknown[] = [
      {},
      null,
      ['Espada'],
      [rows[0], rows[0]],
      [{ ...rows[0], id: 'x y' }],
      [{ ...rows[0], name: 'x'.repeat(101) }],
      [{ ...rows[0], cells: null }],
      [{ ...rows[0], cells: { dano: 'muito' } }],
      [{ ...rows[0], cells: { atributo: 2 } }],
      Array.from({ length: 41 }, (_, i) => ({ id: `r${i}`, name: '', cells: {} })),
    ]
    for (const value of bad) expect(cleanValue(list, value)).toBeNull()
  })

  it('reads older values so that a change can be sent', () => {
    expect(listRows(list, ['Espada', '', 'Arco'])).toEqual([
      { id: 'l0', name: 'Espada', cells: {} },
      { id: 'l2', name: 'Arco', cells: {} },
    ])
    expect(listRows(list, { linha_1: 3 })).toEqual([])
    const stale = listRows(list, [{ id: 'a', name: 'Espada', cells: { dano: 'x', atributo: 9 } }])
    expect(stale).toEqual([{ id: 'a', name: 'Espada', cells: {} }])
    expect(cleanValue(list, stale)).toEqual(stale)
    expect(sortedRows(rows).map((r) => r.name)).toEqual(['Arco', 'Espada'])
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
