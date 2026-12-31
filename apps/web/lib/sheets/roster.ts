import {
  CHARACTERS_PER_PLAYER_MAX,
  CHARACTERS_PER_TABLE_MAX,
  type CharacterStatus,
} from '@share/shared/sheet'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import { characters, tableMembers, users } from '@/db/schema'
import { inPlayId } from './in-play'

/** Who has which characters at a mesa: limits, the one in play, tokens. */

/** Why one more character does not fit at the mesa, or null. The Mestre only has the mesa's limit. */
export async function rosterProblem(
  db: Db,
  channelId: string,
  userId: string,
  isMestre: boolean,
): Promise<string | null> {
  const [count] = await db
    .select({
      all: sql<number>`count(*)::int`,
      own: sql<number>`(count(*) filter (where ${characters.ownerId} = ${userId}))::int`,
    })
    .from(characters)
    .where(eq(characters.channelId, channelId))
  if ((count?.all ?? 0) >= CHARACTERS_PER_TABLE_MAX) {
    return `A mesa já tem ${CHARACTERS_PER_TABLE_MAX} fichas. Apague alguma para criar outra.`
  }
  if (!isMestre && (count?.own ?? 0) >= CHARACTERS_PER_PLAYER_MAX) {
    return `Você já tem ${CHARACTERS_PER_PLAYER_MAX} fichas nesta mesa. Apague alguma para criar outra.`
  }
  return null
}

/** A Jogador of the mesa, who may be given a character; null for anyone else. */
export async function playerAt(
  db: Db,
  channelId: string,
  userId: string,
): Promise<{ id: string; nickname: string } | null> {
  const [row] = await db
    .select({ id: users.id, nickname: users.nickname })
    .from(tableMembers)
    .innerJoin(users, eq(users.id, tableMembers.userId))
    .where(
      and(
        eq(tableMembers.channelId, channelId),
        eq(tableMembers.userId, userId),
        eq(tableMembers.tag, 'jogador'),
      ),
    )
    .limit(1)
  return row ?? null
}

/** What the Mestre makes or hands over needs no approval; a Jogador's starts as a draft. */
export const newStatus = (byMestre: boolean): CharacterStatus => (byMestre ? 'approved' : 'draft')

/**
 * Someone just got a character: keeps the one they had in play written down
 * (or puts this one in play, when it is their first), so their portrait never
 * changes by itself.
 */
export async function settleInPlay(
  db: Db,
  channelId: string,
  userId: string,
  characterId: string,
): Promise<void> {
  const at = and(eq(tableMembers.channelId, channelId), eq(tableMembers.userId, userId))
  const [[member], own] = await Promise.all([
    db
      .select({ characterId: tableMembers.characterId, tag: tableMembers.tag })
      .from(tableMembers)
      .where(at)
      .limit(1),
    db
      .select({ id: characters.id })
      .from(characters)
      .where(and(eq(characters.channelId, channelId), eq(characters.ownerId, userId)))
      .orderBy(asc(characters.createdAt)),
  ])
  // The Mestre speaks as a character only by choosing it.
  if (!member || member.tag === 'mestre') return
  // Last, even when it is older than the ones they already had.
  const before = own.map((c) => c.id).filter((id) => id !== characterId)
  const next = inPlayId(member.characterId, [...before, characterId])
  if (next !== member.characterId) {
    await db.update(tableMembers).set({ characterId: next }).where(at)
  }
}

/**
 * The character's tokens on the mesa's maps go to its new owner, who moves
 * them from now on. Returns the scenes that changed, with their new seq.
 */
export async function handTokens(
  db: Db,
  channelId: string,
  characterId: string,
  userId: string,
): Promise<{ id: string; seq: number }[]> {
  const result = await db.execute<{ id: string; seq: string | number }>(sql`
    with scenes as (
      update vtt_scenes s set seq = s.seq + 1, updated_at = now()
      where s.channel_id = ${channelId}::uuid and exists (
        select 1 from vtt_items i
        where i.scene_id = s.id and i.kind = 'token' and not i.deleted
          and i.data->>'characterId' = ${characterId}::text
      )
      returning s.id, s.seq
    ), tokens as (
      update vtt_items i
      set data = jsonb_set(i.data, '{owners}', jsonb_build_array(${userId}::text)),
        seq = scenes.seq, updated_at = now()
      from scenes
      where i.scene_id = scenes.id and i.kind = 'token' and not i.deleted
        and i.data->>'characterId' = ${characterId}::text
    )
    select id, seq from scenes
  `)
  return result.rows.map((r) => ({ id: r.id, seq: Number(r.seq) }))
}
