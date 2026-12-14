import type { ChatEnvelope } from '@share/shared/chat'
import { findMentions } from '@share/shared/mentions'

type Stored = ChatEnvelope & { seq: number }

/** The text a message carries, where a mention can be. */
function textOf(envelope: ChatEnvelope): string | null {
  const event = envelope.event
  if (event.kind === 'text') return event.text
  if (event.kind === 'file') return event.text ?? null
  return null
}

/** The text of new messages that may mention someone, by seq. */
export function mentionTexts(stored: Stored[]): { seq: number; text: string }[] {
  return stored.flatMap((e) => {
    const text = textOf(e)
    return text?.includes('@') ? [{ seq: e.seq, text }] : []
  })
}

/**
 * Who each message mentions: `@nickname` of someone who can see the channel,
 * or all of them for `@here` (only if the author may use it; otherwise it
 * pings nobody). Nobody is told they mentioned themselves.
 */
export function mentionTargets(
  texts: { seq: number; text: string }[],
  viewers: { id: string; nickname: string }[],
  authorId: string,
  allowHere: boolean,
): Record<number, string[]> {
  const byName = new Map(viewers.map((m) => [m.nickname, m.id]))
  const nicknames = viewers.map((m) => m.nickname)
  const out: Record<number, string[]> = {}
  for (const { seq, text } of texts) {
    const { here, names } = findMentions(text, nicknames)
    const ids = [
      ...(here && allowHere ? viewers.map((m) => m.id) : []),
      ...[...names].map((n) => byName.get(n)!),
    ]
    const targets = [...new Set(ids)].filter((id) => id && id !== authorId)
    if (targets.length) out[seq] = targets
  }
  return out
}

/**
 * Who a voice channel's mention can reach on the server: those who see the
 * channel and are not in the call. People in the call hear of it there (the
 * chat is live for them), so they are not counted twice.
 */
export const outsideCall = (viewerIds: string[], inCall: ReadonlySet<string>) =>
  viewerIds.filter((id) => !inCall.has(id))
