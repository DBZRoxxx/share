import type { SheetLayout } from '@share/shared/sheet'
import { describe, expect, it } from 'vitest'
import { seatBar } from './data'

const layout = (extra: { color?: string; seat?: boolean }): SheetLayout => ({
  size: { w: 210, h: 297 },
  pages: 1,
  fields: [
    {
      id: 'frio',
      key: 'frio',
      type: 'resource',
      label: 'Frio',
      page: 0,
      x: 10,
      y: 10,
      w: 60,
      h: 16,
      editableBy: 'owner',
      max: '10',
      ...extra,
    },
  ],
})

describe('seatBar', () => {
  const data = { frio: { value: 3 } }

  it('sends the bar with its color only when it has one', () => {
    expect(seatBar(layout({ seat: true, color: '#3fa7c6' }), data)).toEqual({
      label: 'Frio',
      value: 3,
      max: 10,
      color: '#3fa7c6',
    })
    expect(seatBar(layout({ seat: true }), data)).toEqual({ label: 'Frio', value: 3, max: 10 })
  })

  it('is null without a seat resource', () => {
    expect(seatBar(layout({}), data)).toBeNull()
  })
})
