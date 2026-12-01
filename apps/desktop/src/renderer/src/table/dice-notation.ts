import type { RollResult } from '@share/shared/chat'

/** Dice the box has; others (a d3, a d7) are left out of the animation. */
const SIDES = new Set([4, 6, 8, 10, 12, 20])
/** More dice than this only slows the throw down. */
const MAX_DICE = 20

/**
 * The box's notation for a server roll: `2d20+1d6@14,3,5`, the dice landing
 * on these values. A d100 is two dice, tens and units (57: 50 and 7; 100:
 * "00" and "0"). Null when nothing can be shown.
 */
export function diceNotation(result: RollResult): string | null {
  const sets: string[] = []
  const values: number[] = []
  let count = 0
  const add = (sides: number, rolled: number[]) => {
    const take = rolled.slice(0, MAX_DICE - count)
    if (!take.length) return
    sets.push(`${take.length}d${sides}`)
    values.push(...take)
    count += take.length
  }
  for (const t of result.terms) {
    if (t.sides === 100) {
      const tens: number[] = []
      const units: number[] = []
      for (const r of t.results.slice(0, Math.floor((MAX_DICE - count) / 2))) {
        tens.push((Math.floor(r / 10) % 10 || 10) * 10)
        units.push(r % 10 || 10)
      }
      add(100, tens)
      add(10, units)
    } else if (SIDES.has(t.sides)) {
      add(t.sides, t.results)
    }
  }
  return sets.length ? `${sets.join('+')}@${values.join(',')}` : null
}
