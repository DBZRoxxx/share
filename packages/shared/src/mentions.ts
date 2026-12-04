/**
 * Mentions in chat text: `@nickname` (a Portal member; nicknames may have
 * spaces, so they are matched against the known names, longest first) and
 * `@here` (everyone in the Portal). Matching ignores case. A mention must not
 * be glued to a letter or digit on either side ("e-mail@here.com" isn't one).
 */

export const HERE = 'here'

const WORD = /[\p{L}\p{N}_]/u

const isWordChar = (ch: string | undefined) => !!ch && WORD.test(ch)

export type MentionPart =
  | { kind: 'text'; text: string }
  /** `name` is the nickname as written in the list given, or HERE. */
  | { kind: 'mention'; text: string; name: string }

/**
 * Splits text into plain parts and mentions of `@here` or of one of
 * `nicknames`. Unknown `@words` stay text.
 */
export function splitMentions(text: string, nicknames: readonly string[]): MentionPart[] {
  if (!text.includes('@')) return [{ kind: 'text', text }]
  const names = [...new Set([HERE, ...nicknames.filter(Boolean)])].sort(
    (a, b) => b.length - a.length,
  )
  const lower = text.toLocaleLowerCase()
  const lowerNames = names.map((n) => n.toLocaleLowerCase())
  const parts: MentionPart[] = []
  let plain = ''
  let i = 0
  while (i < text.length) {
    if (text[i] === '@' && !isWordChar(text[i - 1])) {
      const at = lowerNames.findIndex(
        (n) => lower.startsWith(n, i + 1) && !isWordChar(text[i + 1 + n.length]),
      )
      if (at !== -1) {
        const length = 1 + lowerNames[at]!.length
        if (plain) parts.push({ kind: 'text', text: plain })
        plain = ''
        parts.push({ kind: 'mention', text: text.slice(i, i + length), name: names[at]! })
        i += length
        continue
      }
    }
    plain += text[i]
    i++
  }
  if (plain) parts.push({ kind: 'text', text: plain })
  return parts
}

/** Who `text` mentions among `nicknames` (as given), and whether it says `@here`. */
export function findMentions(
  text: string,
  nicknames: readonly string[],
): { here: boolean; names: Set<string> } {
  const names = new Set<string>()
  let here = false
  for (const part of splitMentions(text, nicknames)) {
    if (part.kind !== 'mention') continue
    if (part.name === HERE) here = true
    else names.add(part.name)
  }
  return { here, names }
}

/**
 * Whether `text` calls this person: `@here` or `@<their nickname>`. `others`
 * are the other names that can be mentioned there, so "@Ana Maria" does not
 * count as "@Ana".
 */
export function mentionsMe(
  text: string,
  myNickname: string,
  others: readonly string[] = [],
): boolean {
  if (!text.includes('@')) return false
  const { here, names } = findMentions(text, myNickname ? [myNickname, ...others] : others)
  if (here) return true
  const me = myNickname.toLocaleLowerCase()
  return !!me && [...names].some((n) => n.toLocaleLowerCase() === me)
}
