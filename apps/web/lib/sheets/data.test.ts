import { sheetLayoutSchema, type ListRow, type SheetLayout } from '@share/shared/sheet'
import { BUILTIN_SHEETS } from '@share/shared/sheets'
import { describe, expect, it } from 'vitest'
import { applyDataPatch } from './data'

const base = BUILTIN_SHEETS.dnd5e.build()
const layout: SheetLayout = {
  ...base,
  fields: base.fields.map((f) => (f.key === 'xp' ? { ...f, editableBy: 'mestre' as const } : f)),
}

describe('applyDataPatch', () => {
  it('sets fields of the sheet and keeps the rest', () => {
    const r = applyDataPatch(
      layout,
      { des: 10, old_key: 'kept' },
      { des: 16, t_furtividade: [true] },
      false,
    )
    expect(r).toEqual({ data: { des: 16, t_furtividade: [true], old_key: 'kept' } })
  })

  it('refuses computed, static and unknown fields', () => {
    for (const key of ['prof', 'furtividade', 't_pericias', 'nope']) {
      const r = applyDataPatch(layout, {}, { [key]: 1 }, true)
      expect('error' in r && r.status, key).toBe(400)
    }
  })

  it('leaves Mestre-only fields to the Mestre', () => {
    expect(applyDataPatch(layout, {}, { xp: 300 }, false)).toMatchObject({ status: 403 })
    expect(applyDataPatch(layout, {}, { xp: 300 }, true)).toEqual({ data: { xp: 300 } })
  })

  it('checks value types', () => {
    expect(applyDataPatch(layout, {}, { des: '16' }, false)).toMatchObject({ status: 400 })
    expect(applyDataPatch(layout, {}, { pv: { value: 'x' } }, false)).toMatchObject({ status: 400 })
  })

  it('only clears images (uploads go through the portrait route)', () => {
    expect(
      applyDataPatch(layout, {}, { retrato: 'https://evil.example/x.png' }, false),
    ).toMatchObject({ status: 400 })
    expect(applyDataPatch(layout, { retrato: 'https://a' }, { retrato: '' }, false)).toEqual({
      data: {},
    })
  })

  it('null removes a value', () => {
    expect(applyDataPatch(layout, { des: 12 }, { des: null }, false)).toEqual({ data: {} })
  })

  it('caps the size', () => {
    const long = 'x'.repeat(5000)
    const patch = Object.fromEntries(
      layout.fields.filter((f) => f.type === 'longtext').map((f) => [f.key, long]),
    )
    const big = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`legacy_${i}`, long]))
    expect(applyDataPatch(layout, big, patch, false)).toMatchObject({ status: 413 })
  })
})

describe('inventories', () => {
  const MESA = '22222222-2222-4222-8222-222222222222'
  const picture = (mesa = MESA) => `https://x.public.blob.vercel-storage.com/items/${mesa}/a.webp`
  const bag = sheetLayoutSchema.parse({
    ...base,
    fields: [
      {
        id: 'bag',
        key: 'bolsa',
        label: 'Bolsa',
        type: 'list',
        page: 0,
        x: 0,
        y: 0,
        w: 50,
        h: 50,
        editableBy: 'owner',
        rows: 4,
        dynamic: true,
        inventory: true,
        columns: [{ key: 'qtd', label: 'Qtd', type: 'number' }],
      },
    ],
  })
  const row = (id: string, extra: Partial<ListRow> = {}): ListRow => ({
    id,
    name: id,
    cells: { qtd: 1 },
    ...extra,
  })
  const patch = (had: ListRow[], sent: ListRow[], removedRows?: string[]) => {
    const r = applyDataPatch(bag, { bolsa: had }, { bolsa: sent }, false, {
      channelId: MESA,
      removedRows,
    })
    return 'error' in r ? r.error : (r.data.bolsa as ListRow[])
  }

  it('keep an item given while the player was writing', () => {
    const given = row('pocao', { image: picture() })
    expect(patch([row('corda'), given], [row('corda', { name: 'Corda longa' })], [])).toEqual([
      row('corda', { name: 'Corda longa' }),
      given,
    ])
  })

  it('let go of the lines taken out', () => {
    expect(patch([row('corda'), row('tocha')], [row('corda')], ['tocha'])).toEqual([row('corda')])
    expect(patch([row('corda')], [], ['corda'])).toEqual([])
  })

  it('keep the picture when an app from before inventories saves', () => {
    const had = row('pocao', { image: picture(), note: 'Cura' })
    expect(patch([had, row('corda')], [row('pocao', { cells: { qtd: 2 } })])).toEqual([
      { ...had, cells: { qtd: 2 } },
    ])
  })

  it('let the player change or clear the picture and the description', () => {
    const had = row('pocao', { image: picture(), note: 'Cura' })
    expect(patch([had], [row('pocao')], [])).toEqual([row('pocao')])
  })

  it('take pictures only from this mesa, or already in the inventory', () => {
    const refused = 'Envie a imagem do item pelo botão dela.'
    for (const image of [
      'https://evil.example/items/a.webp',
      `https://evil.example/items/${MESA}/a.webp`,
      picture('33333333-3333-4333-8333-333333333333'),
    ]) {
      expect(patch([], [row('a', { image })], [])).toBe(refused)
      expect(patch([row('a', { image })], [row('a', { image, name: 'b' })], [])).toHaveLength(1)
    }
    expect(patch([], [row('a', { image: picture() })], [])).toHaveLength(1)
  })

  it('do not overflow with what was given meanwhile', () => {
    const full = Array.from({ length: 100 }, (_, i) => row(`r${i}`))
    expect(patch([row('given')], full, [])).toBe('O inventário está cheio.')
  })
})
