import type { PortalSummary } from '@share/shared/portal'
import type { DmThread } from '@share/shared/social'

/**
 * What the user hasn't seen yet, for the taskbar badge and the unread marks:
 * mentions in Portal channels and messages in Sussurros. Pure, so it is tested
 * without the stores.
 */

/** Unread mentions of the user in a channel (`@nickname`, `@here`). */
export const unreadMentions = (portal: PortalSummary, channelId: string) => {
  const read = portal.reads[channelId] ?? 0
  return (portal.mentions?.[channelId] ?? []).filter((seq) => seq > read).length
}

/** Unread mentions across the Portal's channels. */
export const portalMentions = (portal: PortalSummary) =>
  portal.channels.reduce((n, c) => n + unreadMentions(portal, c.id), 0)

export const threadUnread = (t: DmThread) => t.lastSeq > t.readSeq

/**
 * Messages of the Sussurro the user hasn't read. An older server doesn't say
 * which they are: a thread with news then counts as one.
 */
export const threadUnreadCount = (t: DmThread): number => {
  if (!t.unread) return threadUnread(t) ? 1 : 0
  return t.unread.filter((seq) => seq > t.readSeq).length
}

/**
 * Two lists of unread seqs as one, in order and without repeats, leaving out
 * what was read (`readSeq`), so the list doesn't grow over a long session.
 */
export const mergeSeqs = (a: readonly number[], b: readonly number[], readSeq: number): number[] =>
  [...new Set([...a, ...b])].filter((seq) => seq > readSeq).sort((x, y) => x - y)

/**
 * The thread with these message seqs counted as unread, or the same thread
 * when none is new (already listed, or already read).
 */
export function withUnread(thread: DmThread, seqs: readonly number[]): DmThread {
  const known = thread.unread ?? []
  const fresh = seqs.filter((seq) => seq > thread.readSeq && !known.includes(seq))
  return fresh.length ? { ...thread, unread: mergeSeqs(known, fresh, thread.readSeq) } : thread
}

/** The thread read up to `seq`: the messages up to there drop out of its unread list. */
export const readUpTo = (thread: DmThread, seq: number): DmThread => ({
  ...thread,
  readSeq: seq,
  unread: thread.unread?.filter((s) => s > seq),
})

/**
 * Everything the taskbar badge counts: mentions anywhere, plus Sussurro
 * messages. A message request (someone who isn't an amigo yet) counts once,
 * however many messages they send.
 */
export function unseenCount(
  portals: readonly PortalSummary[],
  threads: readonly DmThread[],
  callMentions: number,
): number {
  let n = callMentions
  for (const p of portals) n += portalMentions(p)
  for (const t of threads) {
    const unread = threadUnreadCount(t)
    n += t.request ? Math.min(unread, 1) : unread
  }
  return n
}

/** The number on the badge (it stops at 99, as the mention badges do). */
export const badgeText = (count: number) => (count > 99 ? '99+' : String(count))
