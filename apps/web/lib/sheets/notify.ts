import type { Db } from '@/db'
import { publishUser } from '@/lib/realtime'
import { mestreIds } from '@/lib/tables/store'

/** Tells the owner and the mesa's Mestre that a character changed. Nobody else hears of it. */
export async function notifyCharacter(
  db: Db,
  character: { id: string; channelId: string; ownerId: string },
  deleted = false,
): Promise<void> {
  const to = new Set([character.ownerId, ...(await mestreIds(db, character.channelId))])
  await Promise.all(
    [...to].map((userId) =>
      publishUser(userId, {
        type: 'character',
        id: character.id,
        channelId: character.channelId,
        ...(deleted ? { deleted } : {}),
      }),
    ),
  )
}
