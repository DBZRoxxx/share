import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { characters, type CharacterRow } from '@/db/schema'

type Change = Partial<typeof characters.$inferInsert>

const TRIES = 4

/**
 * Writes a change worked out from the character as it is now. A sheet's data
 * is one value, written whole: if someone else wrote it in between (the player
 * filling it while the Mestre gives an item), the change is worked out again
 * from what they left. Null when the character is gone.
 */
export async function saveCharacter<E extends { error: string; status: number }>(
  db: Db,
  from: CharacterRow,
  change: (row: CharacterRow) => Change | E,
): Promise<{ row: CharacterRow } | E | null> {
  let row: CharacterRow | undefined = from
  for (let i = 0; i < TRIES; i++) {
    const set = change(row)
    if ('error' in set) return set as E
    const [saved] = await db
      .update(characters)
      .set({ ...set, updatedAt: new Date() })
      .where(
        and(
          eq(characters.id, row.id),
          set.data === undefined
            ? undefined
            : sql`${characters.data} = ${JSON.stringify(row.data)}::jsonb`,
        ),
      )
      .returning()
    if (saved) return { row: saved }
    ;[row] = await db.select().from(characters).where(eq(characters.id, from.id)).limit(1)
    if (!row) return null
  }
  return { error: 'A ficha mudou ao mesmo tempo. Tente de novo.', status: 409 } as E
}
