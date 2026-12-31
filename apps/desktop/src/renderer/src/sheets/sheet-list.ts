import type { CharacterSummary } from '@share/shared/sheet'
import type { TableMember } from '@share/shared/table'

/** How the sheets of a mesa are listed: the Mestre's apart, then each Jogador's. */

export interface SheetGroups {
  mestre: CharacterSummary[]
  /** One per person with characters; those with one waiting for the Mestre come first. */
  players: { userId: string; name: string; characters: CharacterSummary[] }[]
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/** Whether a character's name has what was typed, whatever the case and accents. */
export const matchesName = (name: string, search: string) => plain(name).includes(plain(search))

const waiting = (c: CharacterSummary) => c.status === 'pending'

const byName = (a: CharacterSummary, b: CharacterSummary) =>
  Number(waiting(b)) - Number(waiting(a)) || a.name.localeCompare(b.name, 'pt-BR')

export function groupSheets(
  characters: CharacterSummary[],
  members: Pick<TableMember, 'userId' | 'tag'>[],
  search = '',
): SheetGroups {
  const mestres = new Set(members.filter((m) => m.tag === 'mestre').map((m) => m.userId))
  const found = characters.filter((c) => matchesName(c.name, search))
  const people = new Map<string, SheetGroups['players'][number]>()
  for (const c of found) {
    if (mestres.has(c.ownerId)) continue
    const group = people.get(c.ownerId) ?? { userId: c.ownerId, name: c.ownerName, characters: [] }
    group.characters.push(c)
    people.set(c.ownerId, group)
  }
  const players = [...people.values()]
  for (const p of players) p.characters.sort(byName)
  return {
    mestre: found
      .filter((c) => mestres.has(c.ownerId))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    players: players.sort(
      (a, b) =>
        Number(b.characters.some(waiting)) - Number(a.characters.some(waiting)) ||
        a.name.localeCompare(b.name, 'pt-BR'),
    ),
  }
}

export type SeatBarInfo = NonNullable<CharacterSummary['seat']> & { name: string }

/**
 * The life bar under each Jogador's portrait: their character in play, when
 * the user may see it. The Mestre never has one, whatever they own.
 */
export function seatBars(
  characters: CharacterSummary[],
  members: Pick<TableMember, 'userId' | 'tag' | 'characterId'>[],
): Map<string, SeatBarInfo> {
  const bars = new Map<string, SeatBarInfo>()
  for (const m of members) {
    if (m.tag !== 'jogador' || !m.characterId) continue
    const c = characters.find((x) => x.id === m.characterId && x.ownerId === m.userId)
    if (c?.seat && c.seat.max > 0) bars.set(m.userId, { ...c.seat, name: c.name })
  }
  return bars
}
