import type { Redis } from '@upstash/redis'

/**
 * Voice channels are LiveKit rooms with ordinary room ids, so the room chat
 * and music routes work for them unchanged. This marker tells the old
 * /api/token route that a room belongs to a Portal: only members get tokens,
 * through /api/channels/<id>/token.
 */
const key = (roomId: string) => `room:{${roomId}}:portal`

export async function markPortalRooms(redis: Redis, portalId: string, roomIds: string[]) {
  if (!roomIds.length) return
  const pipeline = redis.pipeline()
  for (const roomId of roomIds) pipeline.set(key(roomId), portalId)
  await pipeline.exec()
}

export async function isPortalRoom(redis: Redis, roomId: string): Promise<boolean> {
  return (await redis.exists(key(roomId))) > 0
}
