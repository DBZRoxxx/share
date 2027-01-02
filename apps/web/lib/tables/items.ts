import type { TableItem } from '@share/shared/items'
import { del } from '@vercel/blob'
import { and, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { characters, tableItems } from '@/db/schema'
import { publicBlobAuth } from '@/lib/public-blob'

export const toItem = (row: typeof tableItems.$inferSelect): TableItem => ({
  id: row.id,
  name: row.name,
  note: row.note,
  imageUrl: row.imageUrl,
  updatedAt: row.updatedAt.toISOString(),
})

/** Deletes an item's picture, unless the mesa still shows it: another item, or a copy in an inventory. */
export async function dropItemImage(db: Db, channelId: string, url: string): Promise<void> {
  const auth = publicBlobAuth()
  if (!auth) return
  const [inItem, inSheet] = await Promise.all([
    db
      .select({ id: tableItems.id })
      .from(tableItems)
      .where(and(eq(tableItems.channelId, channelId), eq(tableItems.imageUrl, url)))
      .limit(1),
    db
      .select({ id: characters.id })
      .from(characters)
      .where(
        and(eq(characters.channelId, channelId), sql`strpos(${characters.data}::text, ${url}) > 0`),
      )
      .limit(1),
  ])
  if (inItem.length || inSheet.length) return
  await del(url, auth).catch((error: unknown) => console.error('item image not deleted', error))
}
