/**
 * How often fallback polls run while the realtime stream is open. A little
 * under five minutes, so a timer tick that lands early still counts.
 */
export const HEALTHY_POLL_MS = 290_000

/**
 * Should a fallback poll run on this timer tick? Always while the stream is
 * down; while it is open, rarely, and never in the background: every request
 * costs Redis commands and keeps the server's database awake.
 */
export function pollDue(state: {
  healthy: boolean
  background: boolean
  sinceLastMs: number
}): boolean {
  if (!state.healthy) return true
  return !state.background && state.sinceLastMs >= HEALTHY_POLL_MS
}
