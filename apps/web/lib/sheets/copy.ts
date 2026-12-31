import { CHARACTER_NAME_MAX, type CharacterData } from '@share/shared/sheet'
import { isCharacterImage } from './data'

/** "Lyra" → "Lyra (cópia)", then "Lyra (cópia 2)"…: the first name nobody in `taken` has. */
export function copyName(name: string, taken: string[]): string {
  const base = name.replace(/ \(cópia(?: \d+)?\)$/, '')
  const used = new Set(taken)
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (cópia)' : ` (cópia ${n})`
    const letters = Array.from(base)
    while (letters.join('').length + suffix.length > CHARACTER_NAME_MAX) letters.pop()
    const next = letters.join('').trimEnd() + suffix
    if (!used.has(next)) return next
  }
}

/**
 * The data of a copy. Images get files of their own through `copyImage`, since
 * changing or deleting one deletes its file; one that fails is left out.
 */
export async function copyData(
  data: CharacterData,
  names: { from: string; to: string },
  copyImage: (key: string, url: string) => Promise<string>,
): Promise<CharacterData> {
  const entries = await Promise.all(
    Object.entries(data).map(async ([key, value]) => {
      // The name written on the sheet follows the character's.
      if (key === 'nome' && value === names.from) return [[key, names.to] as const]
      if (isCharacterImage(value)) {
        const url = await copyImage(key, value).catch((error: unknown) => {
          console.error('character image copy failed', error)
          return null
        })
        return url ? [[key, url] as const] : []
      }
      return [[key, value] as const]
    }),
  )
  return Object.fromEntries(entries.flat())
}
