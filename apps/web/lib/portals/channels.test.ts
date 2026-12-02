import { describe, expect, it } from 'vitest'
import { nextPosition, reorder, templateChannels } from './channels'

describe('channels', () => {
  it('builds a template with rooms only for voice', () => {
    let n = 0
    const channels = templateChannels('grupo', () => `room${++n}aaaaa`)
    expect(channels.map((c) => [c.kind, c.name, c.position, c.roomId])).toEqual([
      ['text', 'geral', 0, null],
      ['text', 'avisos', 1, null],
      ['voice', 'Saguão', 2, 'room1aaaaa'],
    ])
  })

  it('adds at the end', () => {
    expect(nextPosition([])).toBe(0)
    expect(nextPosition([{ position: 0 }, { position: 4 }])).toBe(5)
  })

  it('reorders only with the full list', () => {
    const current = ['a', 'b', 'c'].map((id, position) => ({ id, position, name: id }))
    expect(reorder(current, ['c', 'a', 'b'])).toEqual(
      new Map([
        ['c', 0],
        ['a', 1],
        ['b', 2],
      ]),
    )
    expect(reorder(current, ['a', 'b'])).toBeNull()
    expect(reorder(current, ['a', 'a', 'b'])).toBeNull()
    expect(reorder(current, ['a', 'b', 'x'])).toBeNull()
  })

  it('keeps channels the caller cannot see in their place', () => {
    const current = ['a', 'h', 'b', 'c'].map((id, position) => ({ id, position, name: id }))
    const visible = (id: string) => id !== 'h'
    expect(reorder(current, ['c', 'a', 'b'], visible)).toEqual(
      new Map([
        ['c', 0],
        ['h', 1],
        ['a', 2],
        ['b', 3],
      ]),
    )
    expect(reorder(current, ['c', 'a', 'b', 'h'], visible)).toBeNull()
  })
})
