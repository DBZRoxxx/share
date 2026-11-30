import type { SheetLayout } from '@share/shared/sheet'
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
