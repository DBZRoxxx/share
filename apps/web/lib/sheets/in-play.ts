import type { TableTag } from '@share/shared/table'

/**
 * The character a Jogador has in play (the one on their portrait): the chosen
 * one while it is theirs, otherwise the oldest they have.
 */
export function inPlayId(chosen: string | null, ownOldestFirst: string[]): string | null {
  if (chosen && ownOldestFirst.includes(chosen)) return chosen
  return ownOldestFirst[0] ?? null
}

/**
 * The character someone shows at the mesa, on their portrait and in the chat:
 * a Jogador's in play; for the Mestre only the one they chose (otherwise they
 * speak as themselves); none for an Espectador.
 */
export function speakingId(
  tag: TableTag,
  chosen: string | null,
  ownOldestFirst: string[],
): string | null {
  if (tag === 'jogador') return inPlayId(chosen, ownOldestFirst)
  return tag === 'mestre' && chosen && ownOldestFirst.includes(chosen) ? chosen : null
}
