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
    const current = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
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
})
