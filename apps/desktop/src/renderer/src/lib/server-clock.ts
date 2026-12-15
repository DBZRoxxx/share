/** Answers slower than this say too little about when the server read its clock. */
const MAX_ROUND_TRIP_MS = 5_000

/** Server time minus local time, learned from chat responses. */
let offset = 0

/**
 * A server response carried its time (`now`): learn how far the local clock
 * is from it. The server read its clock about halfway through the request,
 * so the estimate is off by at most half the round trip.
 */
export function observeServerTime(serverNow: unknown, sentAt: number, receivedAt: number) {
  if (typeof serverNow !== 'number' || !Number.isFinite(serverNow)) return
  const roundTrip = receivedAt - sentAt
  if (roundTrip < 0 || roundTrip > MAX_ROUND_TRIP_MS) return
  offset = serverNow - (sentAt + receivedAt) / 2
}

/**
 * The current time by the server's clock (the local one until a response
 * says otherwise). Chat events are stamped with it, so a wrong local clock
 * does not put one's own messages out of order.
 */
export function serverNow(): number {
  return Math.round(Date.now() + offset)
}

/** Runs a request whose answer may carry the server's time, and learns from it. */
export async function withServerTime<T extends { now?: number }>(
  call: () => Promise<T>,
): Promise<T> {
  const sentAt = Date.now()
  const res = await call()
  observeServerTime(res.now, sentAt, Date.now())
  return res
}

/** For tests. */
export function resetServerClock() {
  offset = 0
}
