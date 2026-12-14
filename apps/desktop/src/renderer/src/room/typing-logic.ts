/** Someone typing in a conversation (see typing.ts). */
export interface Typer {
  id: string
  name: string
  /** When they started (the first ones are named first). */
  since: number
  /** When the indicator goes away without a new signal. */
  until: number
}

export interface TypingSummary {
  /** The first two people typing, in the order they started. */
  people: { id: string; name: string }[]
  /** More than those two are typing. */
  more: boolean
}

/** Who to show as typing: never the user, nor anyone whose signal ran out by `now`. */
export function typingSummary(typers: Iterable<Typer>, me: string, now = -Infinity): TypingSummary {
  const active = [...typers]
    .filter((t) => t.id !== me && t.until > now)
    .sort((a, b) => a.since - b.since || a.id.localeCompare(b.id))
  return {
    people: active.slice(0, 2).map(({ id, name }) => ({ id, name })),
    more: active.length > 2,
  }
}

/** "Ana", "Ana e Bruno", "Ana, Bruno e mais…". */
export function typingNames({ people, more }: TypingSummary): string {
  const [a, b] = people.map((p) => p.name)
  if (!a) return ''
  if (!b) return a
  return more ? `${a}, ${b} e mais…` : `${a} e ${b}`
}

/** The whole sentence, for screen readers. */
export function typingSentence(summary: TypingSummary): string {
  const names = typingNames(summary)
  if (!names) return ''
  return `${names} ${summary.people.length > 1 ? 'estão' : 'está'} digitando`
}
