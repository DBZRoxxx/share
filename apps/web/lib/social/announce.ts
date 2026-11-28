import type { Db } from '@/db'
import { publishPortal, publishUser } from '@/lib/realtime'
import { friendIds, portalIdsOf } from './store'

/** Someone came online, went away or changed activity: tell whoever lists them. */
export async function announcePresence(db: Db, userId: string): Promise<void> {
  const [friends, portalIds] = await Promise.all([friendIds(db, userId), portalIdsOf(db, userId)])
  await Promise.all([
    ...friends.map((id) => publishUser(id, { type: 'friends' })),
    ...portalIds.map((id) => publishPortal(id, { type: 'members-presence' })),
  ])
}
