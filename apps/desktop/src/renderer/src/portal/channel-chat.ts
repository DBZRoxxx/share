import {
  CHAT_BATCH_MAX,
  isChatAction,
  type ChatEnvelope,
  type ChatEvent,
  type ChatSpeaker,
} from '@share/shared/chat'
import { ChatApiError } from '@/lib/chat-api'
import { channelApi } from '@/lib/portal-api'
import { pollDue } from '@/lib/poll'
import { realtimeHealthy } from '@/lib/realtime'
import { registerFiles, resetAttachments } from '@/room/attachments'
import type { ChatSender } from '@/room/chat-context'
import { loadRoom, outboxAdd, outboxRemove, saveEnvelopes } from '@/room/chat-cache'
import { createChatStore, type ChatStore } from '@/room/chat-store'
import { inBackground } from '@/room/notify'
import { clearTyping } from '@/room/typing'

const PULL_INTERVAL_MS = 60_000
const MAX_BACKOFF_MS = 30_000
/** Text channels kept loaded (switching back to them is instant). */
const KEEP_OPEN = 8

type StoredEnvelope = ChatEnvelope & { seq: number }

/** Who is writing here: the user and, at a mesa, the character they speak as. */
export interface ChannelAuthor {
  id: string
  name: string
  as?: ChatSpeaker
}

/**
 * Local-first sync of one text channel, like the room chat (room/chat-sync.ts)
 * but without a LiveKit room:
 *  - own events show at once, are cached and queued in an outbox that is
 *    flushed to the server in order, with backoff, surviving restarts;
 *  - other people's events arrive through the Portal's realtime channel, and
 *    the server log is pulled after the cursor on open, on reconnect and
 *    periodically, so nothing is missed (every minute while the stream is
 *    down, much less while it is open; see pollDue).
 */
export class ChannelConversation implements ChatSender {
  readonly store: ChatStore = createChatStore()
  private cursor = 0
  private outbox: ChatEvent[] = []
  private flushing = false
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private backoff = 1000
  private pulling: Promise<void> | null = null
  private disposed = false
  private lastPoll = Date.now()
  private readonly timer: ReturnType<typeof setInterval>
  private readonly stopFiles: () => void
  /** Resolves once the cache and the first pull are in. */
  readonly ready: Promise<void>
  /** Server seq of each message (by its id), to know how far the user read. */
  private readonly seqs = new Map<string, number>()

  constructor(
    readonly roomId: string,
    private readonly me: () => ChannelAuthor,
    /** Newest seq the server has for this channel changed (for unread marks). */
    private readonly onSeq: (seq: number) => void,
  ) {
    this.stopFiles = registerFiles(roomId, {
      upload: (fileId, file, onProgress, signal) =>
        channelApi.upload(roomId, fileId, file, onProgress, signal),
      fileUrl: (fileId) => channelApi.fileUrl(roomId, fileId),
    })
    this.timer = setInterval(() => {
      const sinceLastMs = Date.now() - this.lastPoll
      if (!pollDue({ healthy: realtimeHealthy(), background: inBackground(), sinceLastMs })) return
      this.lastPoll = Date.now()
      void this.pull()
    }, PULL_INTERVAL_MS)
    this.ready = this.start()
  }

  private async start() {
    const cached = await loadRoom(this.roomId)
    if (this.disposed) return
    this.cursor = cached.cursor
    this.remember(cached.envelopes)
    const known = new Set(this.outbox.map((e) => e.id))
    this.outbox = [...cached.outbox.filter((e) => !known.has(e.id)), ...this.outbox]
    const chat = this.store.getState()
    chat.apply(cached.envelopes)
    chat.setUnsynced(
      this.outbox.map((e) => e.id),
      true,
    )
    await this.pull()
    void this.flush()
  }

  dispose() {
    this.disposed = true
    clearInterval(this.timer)
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.stopFiles()
    resetAttachments(this.roomId)
  }

  /** The connection came back: catch up and send what is waiting. */
  resync() {
    void this.pull().then(() => this.flush())
  }

  /** Events the server stored and published (ours included). */
  receive(envelopes: StoredEnvelope[]) {
    if (!envelopes.length) return
    this.remember(envelopes)
    // Their message arrived: they are no longer typing it.
    for (const e of envelopes) if (!isChatAction(e.event)) clearTyping(this.roomId, e.from)
    const changed = this.store.getState().apply(envelopes)
    void saveEnvelopes(this.roomId, envelopes)
    const seqs = envelopes.map((e) => e.seq).sort((a, b) => a - b)
    // Contiguous with what we have: just move the cursor; otherwise fetch the gap.
    if (seqs[0] === this.cursor + 1 && seqs.every((s, i) => s === seqs[0]! + i)) {
      this.cursor = seqs.at(-1)!
      void saveEnvelopes(this.roomId, [], this.cursor)
    } else if (seqs.at(-1)! > this.cursor) {
      void this.pull()
    }
    this.onSeq(seqs.at(-1)!)
    return changed
  }

  send(event: ChatEvent) {
    const me = this.me()
    const envelope: ChatEnvelope = {
      from: me.id,
      fromName: me.name,
      ...(me.as && !isChatAction(event) && { as: me.as }),
      event,
    }
    const chat = this.store.getState()
    chat.apply([envelope])
    chat.setUnsynced([event.id], true)
    void saveEnvelopes(this.roomId, [envelope])
    this.outbox.push(event)
    void outboxAdd(this.roomId, event)
    this.scheduleFlush(0)
  }

  typing() {
    if (this.disposed || !navigator.onLine) return
    void channelApi.typing(this.roomId).catch(() => undefined)
  }

  /** Newest seq loaded so far. */
  get seq() {
    return this.cursor
  }

  /** The server seq of a message, once the server stored it. */
  seqOf(messageId: string): number | undefined {
    return this.seqs.get(messageId)
  }

  private remember(envelopes: ChatEnvelope[]) {
    for (const e of envelopes) {
      if (e.seq && !isChatAction(e.event)) this.seqs.set(e.event.id, e.seq)
    }
  }

  private scheduleFlush(delay: number) {
    if (this.disposed || this.flushTimer) return
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      void this.flush()
    }, delay)
  }

  private async flush() {
    if (this.flushing || this.disposed || !this.outbox.length) return
    this.flushing = true
    try {
      while (this.outbox.length && !this.disposed) {
        const batch = this.outbox.slice(0, CHAT_BATCH_MAX)
        let done: string[]
        try {
          const res = await channelApi.post(this.roomId, batch)
          for (const r of res.rejected) console.warn('[channel] server rejected', r.id, r.reason)
          done = [...res.accepted, ...res.rejected.map((r) => r.id)]
        } catch (error) {
          if (error instanceof ChatApiError && !error.transient && error.status !== 0) {
            console.error('[channel] dropping batch', error)
            done = batch.map((e) => e.id)
          } else {
            throw error
          }
        }
        const doneSet = new Set(done)
        this.outbox = this.outbox.filter((e) => !doneSet.has(e.id))
        void outboxRemove(this.roomId, done)
        this.store.getState().setUnsynced(done, false)
        if (!batch.some((e) => doneSet.has(e.id))) this.outbox = this.outbox.slice(batch.length)
      }
      this.backoff = 1000
    } catch (error) {
      console.warn('[channel] sync failed, retrying', error)
      this.scheduleFlush(this.backoff)
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
    } finally {
      this.flushing = false
    }
  }

  pull(): Promise<void> {
    this.pulling ??= (async () => {
      try {
        for (let page = 0; page < 50 && !this.disposed; page++) {
          const res = await channelApi.events(this.roomId, this.cursor)
          if (this.disposed) return
          this.remember(res.events)
          if (res.events.length) this.store.getState().apply(res.events)
          void saveEnvelopes(this.roomId, res.events, res.cursor)
          if (res.cursor > this.cursor) {
            this.cursor = res.cursor
            this.onSeq(res.cursor)
          }
          if (!res.more) break
        }
      } catch (error) {
        console.warn('[channel] pull failed', error)
      } finally {
        this.pulling = null
      }
    })()
    return this.pulling
  }
}

/** Open text channels, most recently used last. */
const open = new Map<string, ChannelConversation>()

/** The conversation of a text channel, opening it if needed. */
export function openChannel(
  channelId: string,
  me: () => ChannelAuthor,
  onSeq: (channelId: string, seq: number) => void,
): ChannelConversation {
  let conversation = open.get(channelId)
  if (conversation) {
    open.delete(channelId)
  } else {
    conversation = new ChannelConversation(channelId, me, (seq) => onSeq(channelId, seq))
  }
  open.set(channelId, conversation)
  for (const [id, c] of open) {
    if (open.size <= KEEP_OPEN) break
    c.dispose()
    open.delete(id)
  }
  return conversation
}

/** The conversation of a text channel if it is loaded. */
export const loadedChannel = (channelId: string) => open.get(channelId) ?? null

export function forEachLoadedChannel(fn: (c: ChannelConversation) => void) {
  for (const c of open.values()) fn(c)
}

/** Signing out or the channel was deleted. */
export function closeChannels(ids?: string[]) {
  for (const [id, c] of open) {
    if (ids && !ids.includes(id)) continue
    c.dispose()
    open.delete(id)
  }
}
