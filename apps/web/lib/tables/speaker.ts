import type { ChatSpeaker } from '@share/shared/chat'
import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '@/db'
import { characters, tableMembers } from '@/db/schema'
import { speakingId } from '@/lib/sheets/in-play'

/** The character someone speaks as at a mesa; null when they speak as themselves. */
export async function speakerAt(
  db: Db,
  channelId: string,
  userId: string,
): Promise<ChatSpeaker | null> {
  const rows = await db
    .select({
      tag: tableMembers.tag,
      chosen: tableMembers.characterId,
      id: characters.id,
      name: characters.name,
      portraitUrl: characters.portraitUrl,
    })
    .from(tableMembers)
    .innerJoin(
      characters,
      and(
        eq(characters.channelId, tableMembers.channelId),
        eq(characters.ownerId, tableMembers.userId),
      ),
    )
    .where(and(eq(tableMembers.channelId, channelId), eq(tableMembers.userId, userId)))
    .orderBy(asc(characters.createdAt))
  const first = rows[0]
  if (!first) return null
  const id = speakingId(
    first.tag,
    first.chosen,
    rows.map((r) => r.id),
  )
  const c = rows.find((r) => r.id === id)
  return c ? { id: c.id, name: c.name, portraitUrl: c.portraitUrl } : null
}
