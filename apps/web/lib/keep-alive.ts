import { after } from 'next/server'

/**
 * Lets work that is not awaited (telling others about a change) finish even
 * though the response has gone out: without this the function may be frozen
 * halfway and the change never reaches anyone. Outside a request it just runs.
 */
export function keepAlive<T>(work: Promise<T>): Promise<T> {
  try {
    after(work.then(() => undefined))
  } catch {
    // Not in a request (tests, scripts).
  }
  return work
}
