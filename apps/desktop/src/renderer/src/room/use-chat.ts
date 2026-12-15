import {
  CHAT_SYNC_MAX,
  isChatAction,
  parseChatEvent,
  type ChatEnvelope,
  type ChatEvent,
  type ChatHistory,
} from '@share/shared/chat'
import { mentionsMe } from '@share/shared/mentions'
import { RoomEvent, type Participant, type RemoteParticipant, type Room } from 'livekit-client'
import { useEffect, useMemo } from 'react'
import { chatApi } from '@/lib/chat-api'
import { serverNow } from '@/lib/server-clock'
import { forgetAttachment, registerFiles, resetAttachments } from './attachments'
import { makeChatActions, type ChatBackend } from './chat-context'
import { useChat } from './chat-store'
import { ChatSync, TOPIC_CHAT, TOPIC_TYPING } from './chat-sync'
import { stageFiles } from './stage-files'
import { displayName } from './media-tile'
import { deliverChatNotice } from './notify'
import { chatNotice } from './notify-rules'
import { useRoomUi } from './room-ui'
import { clearConversation, clearTyping, setTyping } from './typing'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'

/** v0.2 peers ask the oldest participant for the history over RPC. */
const RPC_HISTORY = 'share.chat.history'
const TOPIC_HISTORY = 'share.chat.history'
/** Live messages whose clock is further off than this get the local time. */
const MAX_CLOCK_SKEW_MS = 30_000

let sync: ChatSync | null = null

/** True when the user can't see the chat right now (other tab, hidden, unfocused). */
function chatHidden(): boolean {
  return useRoomUi.getState().panel !== 'chat' || document.hidden || !document.hasFocus()
}

/**
 * Whether a message in the call's chat calls the user: `@here` or their
 * nickname, in a Portal voice channel (a Sussurro call has no mentions).
 */
function callsMe(event: ChatEvent): boolean {
  const text = event.kind === 'text' || event.kind === 'file' ? event.text : undefined
  if (!text?.includes('@')) return false
  const target = useCall.getState().target
  if (target?.kind !== 'portal' || !target.portalId || target.channelKind === 'table') return false
  const myName = useAuth.getState().profile?.nickname
  if (!myName) return false
  const others = usePortals.getState().members[target.portalId]?.map((m) => m.nickname) ?? []
  return mentionsMe(text, myName, others)
}

/** Wires the chat to the room (live) and the server (history) while mounted. */
export function useChatTransport(room: Room, roomId: string, seed: ChatEnvelope[]) {
  useEffect(() => {
    const s = new ChatSync(room, roomId)
    sync = s
    const stopFiles = registerFiles(roomId, {
      upload: (fileId, file, onProgress, signal) =>
        chatApi.upload(roomId, fileId, file, onProgress, signal),
      fileUrl: async (fileId) => (await chatApi.fileUrl(roomId, fileId)).url,
    })
    const nameOf = (identity: string) => {
      const p = room.getParticipantByIdentity(identity)
      return p ? displayName(p) : identity.slice(0, 8)
    }

    room.registerTextStreamHandler(TOPIC_CHAT, (reader, { identity }) => {
      void reader.readAll().then((raw) => {
        const event = parseChatEvent(raw)
        // Rolls only come from the server (mesa log), never from a peer.
        if (!event || event.kind === 'roll') return
        const now = serverNow()
        if (Math.abs(event.ts - now) > MAX_CLOCK_SKEW_MS) event.ts = now
        const fromName = nameOf(identity)
        const isMessage = !isChatAction(event)
        const hidden = isMessage && chatHidden()
        const changed = s.receiveLive({ from: identity, fromName, event }, hidden)
        if (changed && hidden && callsMe(event)) useChat.getState().addMention()
        if (changed) {
          const envelope = { from: identity, fromName, event }
          const chat = useChat.getState()
          const notice = chatNotice(envelope, {
            me: room.localParticipant.identity,
            prefs: usePrefs.getState().notifications,
            messages: chat.messages,
          })
          if (notice) deliverChatNotice(notice)
        }
        if (changed && event.kind === 'delete') forgetDeleted(event.target)
      })
    })

    // Still answer v0.2 peers, in the format they understand.
    room.registerRpcMethod(RPC_HISTORY, async ({ callerIdentity }) => {
      const messages: ChatHistory['messages'] = []
      for (const { payload, from, fromName, deleted } of useChat.getState().messages) {
        if (deleted || payload.kind === 'file' || payload.kind === 'roll') continue
        // v0.2 has no replies: send the plain message.
        const { replyTo: _replyTo, ...plain } = payload
        messages.push({ payload: plain, from, fromName })
      }
      messages.splice(0, Math.max(0, messages.length - CHAT_SYNC_MAX))
      if (messages.length) {
        const history: ChatHistory = { v: 1, messages }
        await room.localParticipant.sendText(JSON.stringify(history), {
          topic: TOPIC_HISTORY,
          destinationIdentities: [callerIdentity],
        })
      }
      return String(messages.length)
    })

    // Keep author names current when someone renames.
    const onName = (name: string | undefined, p: Participant) => {
      if (!name) return
      const { messages } = useChat.getState()
      if (!messages.some((m) => m.from === p.identity && m.fromName !== name)) return
      useChat.setState({
        messages: messages.map((m) => (m.from === p.identity ? { ...m, fromName: name } : m)),
      })
    }
    room.on(RoomEvent.ParticipantNameChanged, onName)

    // Who is typing in the call's chat.
    const onData = (
      _payload: Uint8Array,
      participant?: RemoteParticipant,
      _kind?: unknown,
      topic?: string,
    ) => {
      if (topic !== TOPIC_TYPING || !participant) return
      setTyping(roomId, participant.identity, displayName(participant))
    }
    const onLeft = (p: RemoteParticipant) => clearTyping(roomId, p.identity)
    room.on(RoomEvent.DataReceived, onData)
    room.on(RoomEvent.ParticipantDisconnected, onLeft)

    // Files dropped anywhere in the room go to the chat (and never navigate the window),
    // except where something else took them (a drop zone of its own) and inside dialogs,
    // which are about something else (the painel de sons' file, a PDF to import…).
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return
      const taken = e.defaultPrevented
      e.preventDefault()
      const inDialog = e.target instanceof Element && !!e.target.closest('[role="dialog"]')
      if (taken || inDialog) return
      useRoomUi.getState().setPanel('chat')
      stageFiles(useChat, [...e.dataTransfer.files])
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)

    void s.start(seed)

    return () => {
      s.dispose()
      if (sync === s) sync = null
      room.unregisterTextStreamHandler(TOPIC_CHAT)
      room.unregisterRpcMethod(RPC_HISTORY)
      room.off(RoomEvent.ParticipantNameChanged, onName)
      room.off(RoomEvent.DataReceived, onData)
      room.off(RoomEvent.ParticipantDisconnected, onLeft)
      clearConversation(roomId)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
      stopFiles()
      resetAttachments(roomId)
    }
    // The seed is only read on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, roomId])
}

function forgetDeleted(messageId: string) {
  const m = useChat.getState().messages.find((x) => x.payload.id === messageId)
  if (m?.payload.kind === 'file') forgetAttachment(m.payload.file.id)
}

/** The chat actions of the voice channel you are in. */
export const chatActions = {
  ...makeChatActions(() => sync),
  roomId: () => sync?.roomId ?? null,
}

/** What the call's chat knows about mentions (a Portal voice channel's). */
export type CallMentions = Pick<
  ChatBackend,
  'mentionable' | 'mentionPeople' | 'myName' | 'canMentionHere' | 'nameColor'
>

/** The chat context for the room's chat panel. */
export function useRoomChatBackend(
  room: Room,
  roomId: string,
  label: string,
  mentions?: CallMentions | null,
): ChatBackend {
  return useMemo(
    () => ({
      ...mentions,
      id: roomId,
      store: useChat,
      actions: chatActions,
      me: room.localParticipant.identity,
      nameOf: (identity) => {
        const p = room.getParticipantByIdentity(identity)
        return p ? displayName(p) : null
      },
      placeholder: `Mensagem em ${label}`,
      audience: 'na voz',
    }),
    [room, roomId, label, mentions],
  )
}
