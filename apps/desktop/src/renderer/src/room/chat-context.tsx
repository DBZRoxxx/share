import {
  ATTACHMENT_MAX,
  isImageMime,
  messageSnippet,
  type Attachment,
  type ChatEvent,
  type ChatMessage,
  type ChatSpeaker,
  type Gif,
  type ReplyTo,
} from '@share/shared/chat'
import { TYPING_SEND_MS } from '@share/shared/portal'
import { createContext, useContext } from 'react'
import { toast } from 'sonner'
import { useStore } from 'zustand'
import { shareGif } from '@/lib/gifs'
import { serverNow } from '@/lib/server-clock'
import { describeImage, forgetAttachment, uploadAttachment } from './attachments'
import type { ChatState, ChatStore, StagedFile } from './chat-store'

/** Where a conversation's own events go (the room chat sync or a text channel sync). */
export interface ChatSender {
  /** Conversation id: the room id of a voice channel or a text channel id. */
  readonly roomId: string
  send(event: ChatEvent): void
  /** Tells the others the user is typing (best effort, not stored). */
  typing?(): void
}

export interface ChatActions {
  sendText(text: string, replyTo: ReplyTo | null): void
  sendGif(gif: Gif, query: string, replyTo: ReplyTo | null): void
  /** Each file becomes its own message; the caption goes with the first. */
  sendFiles(staged: StagedFile[], caption: string, replyTo: ReplyTo | null): Promise<void>
  react(target: ChatMessage, emoji: string | null, myIdentity: string): void
  edit(target: ChatMessage, text: string): void
  remove(target: ChatMessage): void
  /** The user is writing a message (sent at most every TYPING_SEND_MS). */
  typing(): void
}

/** A roll `/r` offers to fill in (a quick roll, or one from the viewer's sheet). */
export interface RollSuggestion {
  label: string
  expr: string
  /** Whose it is (a character's name): shown beside it, never sent with the roll. */
  hint?: string
}

/** Everything the chat components need about the conversation they show. */
export interface ChatBackend {
  /** Conversation id (also keys its attachments). */
  id: string
  store: ChatStore
  actions: ChatActions
  /** The local person's identity (account id). */
  me: string
  /** Current display name of someone, when known. */
  nameOf: (identity: string) => string | null
  /** Composer placeholder and label, e.g. "Mensagem em #geral". */
  placeholder: string
  /** Who sees a deletion, for the confirmation ("na sala", "no canal"). */
  audience: string
  /**
   * A conversation with one other person (a Sussurro): who is typing shows
   * as their photo alone, without their name.
   */
  oneOnOne?: boolean
  /**
   * Portal channels: the chat opens at the first new message and tells what
   * is on screen, so the channel is read only as far as the user has seen
   * (unread marks and mentions clear as they scroll).
   */
  reading?: ChatReading
  /** Nicknames that can be @mentioned here (highlighted in messages). */
  mentionable?: readonly string[]
  /** Who the composer offers after `@` (photo and name). */
  mentionPeople?: readonly MentionTarget[]
  /** The local person's nickname, to highlight messages that mention them. */
  myName?: string
  /** False where the person may read but not write (a Portal channel's permissions). */
  canSend?: boolean
  /** False where the person may not attach files. */
  canAttach?: boolean
  /** False where `@here` would ping nobody (it is not offered then). */
  canMentionHere?: boolean
  /** A name color for someone (their Class's), instead of the one from their id. */
  nameColor?: (identity: string) => string | null
  /** Mesas: the character someone plays now (null: none, or not known). */
  characterOf?: (identity: string) => ChatSpeaker | null
  /** Mesas: today's portrait of the characters the user sees, by character id. */
  portraits?: ReadonlyMap<string, string>
  /** Mesas: who the user writes as, when they have characters there. */
  speaking?: ChatSpeaking
  /** Dice rolls with `/r` (mesa chats, for those who may roll). */
  roll?: {
    suggestions: RollSuggestion[]
    run: (expr: string, label: string | null) => Promise<unknown>
  }
}

export interface ChatSpeaking {
  /** Null: as themselves. */
  current: ChatSpeaker | null
  characters: ChatSpeaker[]
  /** The Mestre may speak as themselves; a Jogador with characters is always one of them. */
  mayBeSelf: boolean
  choose: (characterId: string | null) => void
}

export interface MentionTarget {
  id: string
  nickname: string
  avatarUrl: string | null
}

export interface ChatReading {
  /** How far the user had read when the channel opened: later messages are new. */
  readSeq: number
  /** The server seq of a message (undefined until the server stored it). */
  seqOf: (messageId: string) => number | undefined
  /** Resolves once the history is in, so the chat can open at the first new message. */
  ready: Promise<void>
  /** Always opens at the last message, without marking where the new ones start. */
  openAtEnd?: boolean
  /** The messages on screen, and whether the end of the chat is in view. */
  onView: (messageIds: string[], atEnd: boolean) => void
}

const ChatContext = createContext<ChatBackend | null>(null)
export const ChatProvider = ChatContext.Provider

export function useChatBackend(): ChatBackend {
  const backend = useContext(ChatContext)
  if (!backend) throw new Error('Chat components need a ChatProvider')
  return backend
}

/** Selects from the current conversation's chat store. */
export function useChatState<T>(selector: (s: ChatState) => T): T {
  return useStore(useChatBackend().store, selector)
}

const newId = () => crypto.randomUUID()
/** Stamped by the server's clock: a wrong local clock would put the message out of order. */
const base = () => ({ v: 1 as const, id: newId(), ts: serverNow() })

/** Quote for a reply to `m`. */
export function replyQuote(m: ChatMessage): ReplyTo {
  return {
    id: m.payload.id,
    from: m.from,
    fromName: (m.as?.name ?? m.fromName).slice(0, 64),
    ...messageSnippet(m.payload),
  }
}

/** The chat actions of one conversation, sending through whatever `sender` returns. */
export function makeChatActions(sender: () => ChatSender | null): ChatActions {
  const active = () => {
    const s = sender()
    if (!s) toast.error('O chat não está conectado.')
    return s
  }
  let typingAt = 0
  return {
    sendText(text, replyTo) {
      // The message ends the others' "typing": the next one starts it again at once.
      typingAt = 0
      active()?.send({ ...base(), kind: 'text', text: text.trim(), replyTo: replyTo ?? undefined })
    },

    sendGif(gif, query, replyTo) {
      typingAt = 0
      const s = active()
      if (!s) return
      s.send({ ...base(), kind: 'gif', gif, replyTo: replyTo ?? undefined })
      void shareGif(gif.id, query)
    },

    async sendFiles(staged, caption, replyTo) {
      typingAt = 0
      const s = active()
      if (!s) return
      for (const [i, { file }] of staged.entries()) {
        if (file.size > ATTACHMENT_MAX) {
          toast.error(`“${file.name}” passa de 100 MB.`)
          continue
        }
        const fileId = newId()
        const attachment: Attachment = {
          id: fileId,
          name: file.name.trim().slice(0, 200) || 'arquivo',
          size: file.size,
          mime: (file.type || 'application/octet-stream').slice(0, 127),
          ...(isImageMime(file.type) ? await describeImage(file) : {}),
        }
        const event = {
          ...base(),
          kind: 'file' as const,
          file: attachment,
          text: i === 0 && caption.trim() ? caption.trim() : undefined,
          replyTo: i === 0 ? (replyTo ?? undefined) : undefined,
        }
        s.send(event)
        uploadAttachment(s.roomId, fileId, file, () =>
          sender()?.send({ ...base(), kind: 'file-ready', target: event.id }),
        )
      }
    },

    react(target, emoji, myIdentity) {
      const current = target.reactions?.[myIdentity] ?? null
      const next = current === emoji ? null : emoji
      active()?.send({ ...base(), kind: 'react', target: target.payload.id, emoji: next })
    },

    edit(target, text) {
      const trimmed = text.trim()
      if (target.payload.kind === 'text' && !trimmed) return
      active()?.send({ ...base(), kind: 'edit', target: target.payload.id, text: trimmed })
    },

    remove(target) {
      const s = active()
      if (!s) return
      s.send({ ...base(), kind: 'delete', target: target.payload.id })
      if (target.payload.kind === 'file') forgetAttachment(target.payload.file.id)
    },

    typing() {
      const now = Date.now()
      if (now - typingAt < TYPING_SEND_MS) return
      typingAt = now
      sender()?.typing?.()
    },
  }
}
