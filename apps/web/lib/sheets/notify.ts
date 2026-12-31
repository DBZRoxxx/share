import type { Db } from '@/db'
import { channels } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { keepAlive } from '@/lib/keep-alive'
import { publishPortal, publishUser } from '@/lib/realtime'
import { mestreIds } from '@/lib/tables/store'

/** A character's name or portrait changed (created, renamed, deleted): the mesa shows them. */
export function notifyCharacterName(db: Db, channelId: string): Promise<void> {
  return keepAlive(tellMesa(db, channelId))
}

async function tellMesa(db: Db, channelId: string): Promise<void> {
  const [row] = await db
    .select({ portalId: channels.portalId })
    .from(channels)
    .where(eq(channels.id, channelId))
    .limit(1)
  if (row?.portalId) await publishPortal(row.portalId, { type: 'table', channelId })
}

/** A character went to someone else: it is gone for whoever had it. */
export function notifyCharacterGone(
  userId: string,
  character: { id: string; channelId: string },
): Promise<void> {
  return publishUser(userId, {
    type: 'character',
    id: character.id,
    channelId: character.channelId,
    deleted: true,
  })
}

/** Tells the owner and the mesa's Mestre that a character changed. Nobody else hears of it. */
export function notifyCharacter(
  db: Db,
  character: { id: string; channelId: string; ownerId: string },
  deleted = false,
): Promise<void> {
  return keepAlive(tellOwnerAndMestre(db, character, deleted))
}

async function tellOwnerAndMestre(
  db: Db,
  character: { id: string; channelId: string; ownerId: string },
  deleted: boolean,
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
