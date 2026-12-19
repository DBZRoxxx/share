import { getRedis } from '@/lib/chat-db'

/**
 * The Portais each person is an active member of, kept in Redis for a few
 * minutes: the realtime stream reconnects every few minutes and checks this,
 * and without the cache that alone keeps the database from ever sleeping.
 *
 * A Portal missing from the list sends the check to the database, so joining
 * needs nothing here; leaving, being removed or a deleted Portal must call
 * {@link forgetMemberPortals}.
 */

const TTL_S = 600
const key = (userId: string) => `portals-of:{${userId}}`

export async function cachedMemberPortals(userId: string): Promise<Set<string> | null> {
  const redis = getRedis()
  if (!redis) return null
  try {
    const raw = await redis.get<string>(key(userId))
    if (!raw) return null
    const ids: unknown = JSON.parse(raw)
    return Array.isArray(ids) ? new Set(ids.filter((id) => typeof id === 'string')) : null
  } catch (error) {
    console.warn('member cache unavailable', error)
    return null
  }
}

export async function rememberMemberPortals(userId: string, portalIds: string[]): Promise<void> {
  const redis = getRedis()
  if (!redis) return
  try {
    await redis.set(key(userId), JSON.stringify(portalIds), { ex: TTL_S })
  } catch (error) {
    console.warn('member cache unavailable', error)
  }
}

export async function forgetMemberPortals(userIds: string[]): Promise<void> {
  const redis = getRedis()
  if (!redis || !userIds.length) return
  try {
    await redis.del(...userIds.map(key))
  } catch (error) {
    console.warn('member cache unavailable', error)
  }
}
