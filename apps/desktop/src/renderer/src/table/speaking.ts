import type { ChatSpeaker } from '@share/shared/chat'
import type { TableDetail } from '@share/shared/table'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { tableApi } from '@/lib/table-api'
import type { ChatSpeaking } from '@/room/chat-context'
import { useTableCharacters } from '@/stores/sheets'
import { useTables } from '@/stores/tables'

/**
 * The character someone plays at the mesa now, as far as the user knows: the
 * Mestre's is known only to the Mestre.
 */
export function speakerOf(table: TableDetail | null | undefined, userId: string) {
  const m = table?.members.find((x) => x.userId === userId)
  if (!m?.characterId || !m.characterName) return null
  return {
    id: m.characterId,
    name: m.characterName,
    portraitUrl: m.characterPortraitUrl,
  } satisfies ChatSpeaker
}

async function choose(channelId: string, characterId: string | null) {
  try {
    useTables.getState().set(await tableApi.me(channelId, { characterId }))
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não deu certo.')
  }
}

/** Who the user writes as in the mesa's chat, and the portraits known today. */
export function useSpeaking(
  table: TableDetail | null,
  myId: string,
): { speaking: ChatSpeaking | undefined; portraits: ReadonlyMap<string, string> } {
  const characters = useTableCharacters(table?.channelId ?? '')
  const speaking = useMemo(() => {
    const tag = table?.me?.tag
    const mine = characters.filter((c) => c.ownerId === myId)
    if (!table || !mine.length || (tag !== 'jogador' && tag !== 'mestre')) return undefined
    return {
      current: speakerOf(table, myId),
      characters: mine
        .map(({ id, name, portraitUrl }) => ({ id, name, portraitUrl }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      mayBeSelf: tag === 'mestre',
      choose: (id: string | null) => void choose(table.channelId, id),
    }
  }, [table, characters, myId])
  const portraits = useMemo(() => {
    const out = new Map<string, string>()
    for (const m of table?.members ?? []) {
      if (m.characterId && m.characterPortraitUrl) out.set(m.characterId, m.characterPortraitUrl)
    }
    for (const c of characters) if (c.portraitUrl) out.set(c.id, c.portraitUrl)
    return out
  }, [table, characters])
  return { speaking, portraits }
}
