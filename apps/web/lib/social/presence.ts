import type { Activity } from '@share/shared/social'
import type { Redis } from '@upstash/redis'

/**
 * Who has the app open, and what they are doing: one Redis key per person,
 * refreshed by the app every two minutes and gone a while after it stops.
 */

export const PRESENCE_TTL_S = 300
const key = (userId: string) => `presence:{${userId}}`

interface Stored {
  activity: Activity
  at: number
}

/** Live presence of these people (missing: app closed). */
export async function getPresence(
  redis: Redis,
  userIds: string[],
): Promise<Map<string, { activity: Activity }>> {
  const out = new Map<string, { activity: Activity }>()
  if (!userIds.length) return out
  const values = await redis.mget<(string | null)[]>(...userIds.map(key))
  values.forEach((raw, i) => {
    if (!raw) return
    try {
      const stored = JSON.parse(raw) as Stored
      out.set(userIds[i]!, { activity: stored.activity ?? null })
    } catch {
      // Unreadable: treat as offline.
    }
  })
  return out
}

/**
 * Records a heartbeat. True when others should hear about it: the person just
 * came online or is now doing something else.
 */
export async function beat(redis: Redis, userId: string, activity: Activity): Promise<boolean> {
  const value: Stored = { activity, at: Date.now() }
  const previous = await redis.set<string>(key(userId), JSON.stringify(value), {
    ex: PRESENCE_TTL_S,
    get: true,
  })
  if (!previous) return true
  try {
    return JSON.stringify((JSON.parse(previous) as Stored).activity) !== JSON.stringify(activity)
  } catch {
    return true
  }
}

/** The app is closing. True when the person was online. */
export async function leave(redis: Redis, userId: string): Promise<boolean> {
  return (await redis.del(key(userId))) > 0
}
