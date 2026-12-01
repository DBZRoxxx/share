/** Longest nickname allowed (see the profile rules), so a query never runs longer. */
const QUERY_MAX = 45

const WORD = /[\p{L}\p{N}_]/u

/**
 * The `@mention` being typed at the caret: where its `@` is and what follows
 * it. Null when the caret isn't in one (an `@` glued to a word, like an
 * e-mail, doesn't start a mention; nor does `@` followed by a space).
 */
export function mentionQueryAt(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const start = before.lastIndexOf('@')
  if (start < 0) return null
  if (start > 0 && WORD.test(before[start - 1]!)) return null
  const query = before.slice(start + 1)
  if (query.length > QUERY_MAX || query.includes('\n') || /^\s/.test(query)) return null
  return { start, query }
}

/**
 * People whose nickname matches what was typed after `@`, best first:
 * nickname starting with it, then a word of it, then anywhere. Nicknames may
 * have spaces, so the query may too.
 */
export function rankMentions<T extends { nickname: string }>(
  people: readonly T[],
  query: string,
  limit = 8,
): T[] {
  const q = query.toLocaleLowerCase()
  const scored: { person: T; score: number }[] = []
  for (const person of people) {
    const name = person.nickname.toLocaleLowerCase()
    const score = name.startsWith(q)
      ? 0
      : name.split(/[\s._-]+/).some((w) => w.startsWith(q))
        ? 1
        : q && !q.includes(' ') && name.includes(q)
          ? 2
          : -1
    if (score >= 0) scored.push({ person, score })
  }
  return scored
    .sort((a, b) => a.score - b.score || a.person.nickname.localeCompare(b.person.nickname))
    .slice(0, limit)
    .map((s) => s.person)
}

/** The text after picking a mention: `@nickname ` in place of what was typed. */
export function completeMention(
  text: string,
  at: { start: number; query: string },
  nickname: string,
): { text: string; caret: number } {
  const insert = `@${nickname} `
  const end = at.start + 1 + at.query.length
  const rest = text.slice(end).replace(/^ /, '')
  return { text: text.slice(0, at.start) + insert + rest, caret: at.start + insert.length }
}
