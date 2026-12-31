/**
 * The character a Jogador has in play (the one on their portrait): the chosen
 * one while it is theirs, otherwise the oldest they have.
 */
export function inPlayId(chosen: string | null, ownOldestFirst: string[]): string | null {
  if (chosen && ownOldestFirst.includes(chosen)) return chosen
  return ownOldestFirst[0] ?? null
}
