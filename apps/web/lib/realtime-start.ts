/** The store's clock (which numbers the events) may be a little off ours. */
const CLOCK_SLACK_MS = 5_000

/** Tells the app the server time its new channels start from. */
export const REALTIME_FROM_HEADER = 'X-Realtime-From'

/**
 * Where each channel of a realtime stream starts, by the server's clock. The
 * library skips everything up to `last_ack_<channel>`: an app whose computer
 * clock is ahead would ask to start in the future and get no events until
 * then. Channels without a position start now.
 */
export function withServerStart(rawUrl: string, now: number): URL {
  const url = new URL(rawUrl)
  for (const channel of new Set(url.searchParams.getAll('channel'))) {
    const key = `last_ack_${channel}`
    const ms = Number(url.searchParams.get(key)?.split('-')[0])
    if (!ms || ms > now + CLOCK_SLACK_MS) url.searchParams.set(key, String(now))
  }
  return url
}
