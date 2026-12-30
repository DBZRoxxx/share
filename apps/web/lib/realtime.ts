import {
  portalEventSchema,
  portalRealtimeChannel,
  userEventSchema,
  userRealtimeChannel,
  type PortalEvent,
  type UserEvent,
} from '@share/shared/portal'
import { Realtime } from '@upstash/realtime'
import { Redis } from '@upstash/redis'
import { keepAlive } from './keep-alive'

/**
 * Live updates for Portais over Upstash Realtime (Redis Streams + SSE, served
 * by /api/realtime). Each Portal has a channel; each person has one too, for
 * being added to or removed from Portais. Events are hints plus, for messages,
 * the stored envelopes: clients still pull from the database after reconnecting.
 *
 * On Vercel this needs Fluid Compute (billed by active CPU, not by how long a
 * client stays connected).
 */

const schema = { portal: portalEventSchema, user: userEventSchema }

const create = (url: string, token: string) =>
  new Realtime({
    schema,
    redis: new Redis({ url, token }),
    // Missed events are replayed on reconnect; keep a short tail per channel.
    history: { maxLength: 200, expireAfterSecs: 86_400 },
  })

let instance: ReturnType<typeof create> | null | undefined

export function getRealtime() {
  if (instance !== undefined) return instance
  const url = process.env.KV_REST_API_URL
  const token = process.env.KV_REST_API_TOKEN
  instance = url && token ? create(url, token) : null
  return instance
}

/** Best effort: a failed publish never fails the request; clients also poll. */
export function publishPortal(portalId: string, event: PortalEvent): Promise<void> {
  return keepAlive(emitPortal(portalId, event))
}

async function emitPortal(portalId: string, event: PortalEvent): Promise<void> {
  const realtime = getRealtime()
  if (!realtime) return
  try {
    await realtime.channel(portalRealtimeChannel(portalId)).emit('portal', event)
  } catch (error) {
    console.warn('realtime publish failed', error)
  }
}

export function publishUser(userId: string, event: UserEvent): Promise<void> {
  return keepAlive(emitUser(userId, event))
}

async function emitUser(userId: string, event: UserEvent): Promise<void> {
  const realtime = getRealtime()
  if (!realtime) return
  try {
    await realtime.channel(userRealtimeChannel(userId)).emit('user', event)
  } catch (error) {
    console.warn('realtime publish failed', error)
  }
}
