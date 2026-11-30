import type { Db } from '@/db'
import { channels } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { publishPortal, publishUser } from '@/lib/realtime'
import { mestreIds } from '@/lib/tables/store'

/** A character's name changed (created, renamed, deleted): portraits at the mesa show it. */
export async function notifyCharacterName(db: Db, channelId: string): Promise<void> {
  const [row] = await db
    .select({ portalId: channels.portalId })
    .from(channels)
    .where(eq(channels.id, channelId))
    .limit(1)
  if (row?.portalId) await publishPortal(row.portalId, { type: 'table', channelId })
}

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
