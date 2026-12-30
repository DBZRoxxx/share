import { TABLE_SEATS_MAX } from '@share/shared/table'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { Db } from '@/db'
import { tableMembers } from '@/db/schema'
import { publishPortal } from '@/lib/realtime'

/**
 * Places around a mesa. Each Jogador keeps a seat (0, 1, 2…) across sessions
 * and reconnections, so cameras stay put for everyone (and on a stream).
 */

/**
 * Puts someone at the mesa (as Espectador) the first time they come, and tells
 * the others. Opening a mesa asks for this twice at once (its details and the
 * call's token): whichever request adds the person is the one that tells.
 */
export async function takePlace(
  db: Db,
  portalId: string,
  channelId: string,
  userId: string,
): Promise<void> {
  const added = await db
    .insert(tableMembers)
    .values({ channelId, userId })
    .onConflictDoNothing()
    .returning({ userId: tableMembers.userId })
  if (added.length) void publishPortal(portalId, { type: 'table', channelId })
}

/** Taken seats at a mesa: seat → user id. */
export async function takenSeats(db: Db, channelId: string): Promise<Map<number, string>> {
  const rows = await db
    .select({ seat: tableMembers.seat, userId: tableMembers.userId })
    .from(tableMembers)
    .where(and(eq(tableMembers.channelId, channelId), isNotNull(tableMembers.seat)))
  return new Map(rows.map((r) => [r.seat!, r.userId]))
}

/** The first free seat, or null when the mesa is full. */
export function firstFreeSeat(taken: Map<number, string>, ignoring?: string): number | null {
  for (let seat = 0; seat < TABLE_SEATS_MAX; seat++) {
    const who = taken.get(seat)
    if (who === undefined || who === ignoring) return seat
  }
  return null
}
