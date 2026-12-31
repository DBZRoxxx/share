import type { CharacterSummary } from '@share/shared/sheet'
import { describe, expect, it } from 'vitest'
import { groupSheets, matchesName, seatBars } from './sheet-list'

const sheet = (id: string, ownerId: string, extra: Partial<CharacterSummary> = {}) =>
  ({
    id,
    name: id,
    ownerId,
    ownerName: ownerId,
    status: 'approved',
    seat: { label: 'PV', value: 5, max: 10 },
    ...extra,
  }) as CharacterSummary

const members = [
  { userId: 'gm', tag: 'mestre' as const, characterId: 'Orc' },
  { userId: 'ana', tag: 'jogador' as const, characterId: 'Lyra' },
  { userId: 'bia', tag: 'jogador' as const, characterId: null },
]

describe('matchesName', () => {
  it('ignores case, accents and spaces around', () => {
    expect(matchesName('Ézio Conceição', ' ezio conc')).toBe(true)
    expect(matchesName('Lyra', '')).toBe(true)
    expect(matchesName('Lyra', 'orc')).toBe(false)
  })
})

describe('groupSheets', () => {
  const all = [
    sheet('Zed', 'gm'),
    sheet('Orc', 'gm'),
    sheet('Lyra', 'ana'),
    sheet('Brum', 'ana'),
    sheet('Tom', 'bia'),
    sheet('Vex', 'bia', { status: 'pending' }),
    sheet('Old', 'left'),
  ]

  it("keeps the Mestre's apart and puts what waits for approval first", () => {
    const g = groupSheets(all, members)
    expect(g.mestre.map((c) => c.id)).toEqual(['Orc', 'Zed'])
    expect(g.players.map((p) => [p.userId, p.characters.map((c) => c.id)])).toEqual([
      ['bia', ['Vex', 'Tom']],
      ['ana', ['Brum', 'Lyra']],
      ['left', ['Old']],
    ])
  })

  it('searches by character name', () => {
    const g = groupSheets(all, members, 'ly')
    expect(g.mestre).toEqual([])
    expect(g.players.flatMap((p) => p.characters.map((c) => c.id))).toEqual(['Lyra'])
  })
})

describe('seatBars', () => {
  it('shows the character in play and never one for the Mestre', () => {
    const bars = seatBars([sheet('Orc', 'gm'), sheet('Brum', 'ana'), sheet('Lyra', 'ana')], members)
    expect([...bars]).toEqual([['ana', { label: 'PV', value: 5, max: 10, name: 'Lyra' }]])
  })
})
