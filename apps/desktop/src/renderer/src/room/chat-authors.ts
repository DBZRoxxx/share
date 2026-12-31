import type { ChatMessage } from '@share/shared/chat'

/**
 * Consecutive messages from the same person (as the same character, at a
 * mesa) sent in the same minute, as the clock shows it, are grouped.
 */
export function isGrouped(prev: ChatMessage | undefined, m: ChatMessage): boolean {
  return (
    !!prev &&
    prev.from === m.from &&
    prev.as?.id === m.as?.id &&
    Math.floor(prev.payload.ts / 60_000) === Math.floor(m.payload.ts / 60_000)
  )
}

/**
 * The portrait of each character in the chat, by its id. Changing a portrait
 * deletes the old file, which older messages point to: `known` (today's) wins,
 * then the last message's.
 */
export function chatPortraits(
  messages: ChatMessage[],
  known?: ReadonlyMap<string, string>,
): Map<string, string> {
  const out = new Map<string, string>()
  for (const { as } of messages) if (as?.portraitUrl) out.set(as.id, as.portraitUrl)
  for (const [id, url] of known ?? []) out.set(id, url)
  return out
}
