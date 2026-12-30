/**
 * Keeps answers in order: two requests for the same thing may come back
 * swapped, and the older one must not cover the newer. Take a ticket when
 * asking; the ticket says whether its answer is still worth applying.
 */
export function createTickets() {
  const asked = new Map<string, number>()
  const applied = new Map<string, number>()
  return (key: string) => {
    const ticket = (asked.get(key) ?? 0) + 1
    asked.set(key, ticket)
    /** Call once, right before applying the answer. */
    return (): boolean => {
      if ((applied.get(key) ?? 0) > ticket) return false
      applied.set(key, ticket)
      return true
    }
  }
}
