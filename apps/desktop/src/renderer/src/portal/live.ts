import { isChatAction, type ChatEnvelope } from '@share/shared/chat'
import {
  portalRealtimeChannel,
  userRealtimeChannel,
  VOICE_MOVE_TTL_S,
  type ChannelMessages,
  type PortalEvent,
  type TypingSignal,
  type UserEvent,
} from '@share/shared/portal'
import type { TableNote } from '@share/shared/table'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { pollDue } from '@/lib/poll'
import { RealtimeClient, realtimeHealthy } from '@/lib/realtime'
import { serverNow } from '@/lib/server-clock'
import { playSound } from '@/lib/sounds'
import { inBackground, notifyAttention, quiet } from '@/room/notify'
import { chatNotice } from '@/room/notify-rules'
import { setTyping } from '@/room/typing'
import { useAuth } from '@/stores/auth'
import { onRing, onRingEnd, watchRings } from '@/social/ring'
import { useCall } from '@/stores/call'
import { requestKey, useFriends } from '@/stores/friends'
import { openWhisperUserId, useNav } from '@/stores/nav'
import { findChannel, usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'
import { useItems } from '@/stores/items'
import { useSheets } from '@/stores/sheets'
import { useTableUi } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'
import { useVtt } from '@/stores/vtt'
import { resyncTables, watchMyRole } from '@/table/resync'
import { closeChannels, forEachLoadedChannel, loadedChannel } from './channel-chat'
import { callTarget } from './join-channel'
import { usePortalUi } from './portal-ui'

/**
 * Safety net for missed realtime events: this often while the stream is down,
 * much less while it is open (see pollDue).
 */
const POLL_MS = 90_000
/** Typing signals older than this were replayed after a reconnect (some clock skew allowed). */
const TYPING_STALE_MS = 15_000
/** A voice token is handed out before the person is in the room: look again a bit later. */
const VOICE_RECHECK_MS = [1500, 5000]

/**
 * Keeps the Portais current while signed in: loads them, follows the user's and
 * each Portal's realtime channel, and polls slowly in case events were missed.
 */
export function usePortalsLive() {
  const userId = useAuth((s) => (s.status === 'ready' ? (s.profile?.id ?? null) : null))

  useEffect(() => {
    if (!userId) return
    refreshAll()
    const stopRings = watchRings()
    const stopRole = watchMyRole()

    const client = new RealtimeClient(
      ({ channel, data }) => {
        if (channel === userRealtimeChannel(userId)) {
          onUserEvent(data as UserEvent)
          return
        }
        const prefix = portalRealtimeChannel('')
        if (channel.startsWith(prefix))
          onPortalEvent(channel.slice(prefix.length), data as PortalEvent)
      },
      () => {
        refreshAll()
        forEachLoadedChannel((c) => c.resync())
        useVtt.getState().resync()
        resyncTables()
      },
    )
    const subscribe = () =>
      client.setChannels([
        userRealtimeChannel(userId),
        ...usePortals.getState().portals.map((p) => portalRealtimeChannel(p.id)),
      ])
    subscribe()
    client.start()
    const stopSubscribe = usePortals.subscribe((s, prev) => {
      if (s.portals !== prev.portals) subscribe()
    })
    let lastPoll = Date.now()
    const poll = setInterval(() => {
      const sinceLastMs = Date.now() - lastPoll
      if (!pollDue({ healthy: realtimeHealthy(), background: inBackground(), sinceLastMs })) return
      lastPoll = Date.now()
      refreshAll()
      if (!realtimeHealthy()) {
        useVtt.getState().resync()
        resyncTables()
      }
    }, POLL_MS)

    return () => {
      clearInterval(poll)
      stopSubscribe()
      client.stop()
      stopRings()
      stopRole()
      closeChannels()
      usePortals.getState().reset()
      useFriends.getState().reset()
      useTables.getState().reset()
      useSheets.getState().reset()
      useItems.getState().reset()
    }
  }, [userId])
}

function refreshAll() {
  void usePortals.getState().load()
  void useFriends.getState().load()
  void useFriends.getState().loadThreads()
}

function onUserEvent(event: UserEvent) {
  const friends = useFriends.getState()
  switch (event.type) {
    case 'portals':
      void usePortals.getState().load()
      return
    case 'friends': {
      // Before the first load nothing is known yet: what comes is not news.
      const known = friends.status === 'ready' ? new Set(friends.incoming.map(requestKey)) : null
      void friends.load().then(() => {
        if (!known) return
        for (const u of useFriends.getState().incoming) {
          if (known.has(requestKey(u))) continue
          notifyAttention({
            title: `${u.nickname} quer ser seu amigo`,
            body: 'Pedido de amizade no Tavernly.',
            description: '',
            sound: 'message',
            toastId: `friend-${u.id}`,
            from: { id: u.id, name: u.nickname, avatarUrl: u.avatarUrl },
            actionLabel: 'Ver',
            onClick: () => {
              void window.share.app.show()
              useNav.getState().openRequests()
            },
          })
        }
      })
      return
    }
    case 'join-request':
      notifyJoinRequest(event)
      return
    case 'dms':
      void friends.loadThreads()
      return
    case 'channel-messages':
      onChannelMessages(event)
      return
    case 'dm-messages': {
      const seq = Math.max(...event.envelopes.map((e) => e.seq))
      const thread = friends.threads.find((t) => t.channelId === event.channelId)
      // A new Sussurro (or a message request) shows up; answering a request accepts it.
      const answered =
        thread?.request && event.envelopes.some((e) => e.from === useAuth.getState().profile?.id)
      if (!thread || answered) void friends.loadThreads()
      friends.bumpThread(event.channelId, seq)
      // Their messages count on the taskbar until read (a thread not listed yet gets them from the refetch).
      const me = useAuth.getState().profile?.id
      friends.addUnread(
        event.channelId,
        event.envelopes.filter((e) => e.from !== me && !isChatAction(e.event)).map((e) => e.seq),
      )
      loadedChannel(event.channelId)?.receive(event.envelopes)
      for (const envelope of event.envelopes) notifyWhisper(event.channelId, envelope)
      return
    }
    case 'ring':
      onRing(event.channelId, event.from)
      return
    case 'ring-end':
      onRingEnd(event.channelId, event.reason)
      return
    case 'table-note':
      onTableNote(event.note)
      return
    case 'secret-roll':
      // The chat already says there was a roll: this one brings its result.
      if (event.envelope) loadedChannel(event.channelId)?.receive([event.envelope])
      return
    case 'character':
      useSheets.getState().onCharacterEvent(event.id, event.channelId, !!event.deleted)
      return
    case 'voice-mention':
      onVoiceMention(event)
      return
    case 'typing':
      onTyping(event)
      return
    case 'voice-move':
      onVoiceMove(event)
      return
    case 'sheet-published':
      void useSheets.getState().loadTableSheets(event.channelId)
      if (quiet()) return
      toast(`Ficha nova em ${event.tableName}: ${event.name}`, {
        id: `sheet-${event.templateId}`,
        description: 'Você já pode criar um personagem com ela.',
        ...(!hasCharacterWith(event.channelId, event.templateId) && {
          // Time to reach the button.
          duration: 10_000,
          action: {
            label: 'Criar ficha',
            onClick: () => {
              const found = findChannel(event.channelId)
              if (!found) return
              useNav.getState().openPortal(found.portal.id, event.channelId)
              useTableUi.getState().setCreating(event.channelId)
            },
          },
        }),
      })
      return
  }
}

/** Whether the user already plays with this sheet at the mesa (as far as is loaded). */
function hasCharacterWith(channelId: string, templateId: string): boolean {
  const me = useAuth.getState().profile?.id
  const list = useSheets.getState().tableCharacters[channelId] ?? []
  return list.some((c) => c.ownerId === me && c.templateId === templateId)
}

/**
 * Someone mentioned the user in a voice channel's chat while they were outside
 * the call: the channel shows it until they read that chat (see
 * useClearVoiceMentions), and they are told now.
 */
function onVoiceMention(event: Extract<UserEvent, { type: 'voice-mention' }>) {
  const found = findChannel(event.channelId)
  // In that call already (joined after the server looked): its chat tells them.
  if (!found || useCall.getState().target?.channelId === event.channelId) return
  usePortals.getState().addMention(event.channelId, event.seq)
  const me = useAuth.getState().profile?.id
  if (!me) return
  const notice = chatNotice(event.envelope, {
    me,
    prefs: usePrefs.getState().notifications,
    messages: [],
  })
  if (!notice) return
  const where = `🔊 ${found.channel.name} · ${found.portal.name}`
  notifyAttention({
    title: `${notice.fromName} mencionou você em 🔊 ${found.channel.name}`,
    body: notice.body,
    description: `${notice.body.length > 100 ? `${notice.body.slice(0, 100)}…` : notice.body} — ${where}`,
    sound: notice.kind,
    toastId: `voice-mention-${event.channelId}`,
    from: { id: event.envelope.from, name: event.envelope.fromName },
    onClick: () => {
      void window.share.app.show()
      useNav.getState().openPortal(found.portal.id)
    },
  })
}

/**
 * Someone moved the user to another voice channel: switch calls, unless they
 * already left the first one or this is an old event replayed by a reconnect.
 */
function onVoiceMove(event: Extract<UserEvent, { type: 'voice-move' }>) {
  const { channel } = event
  if (useCall.getState().target?.channelId !== event.from || !channel.roomId) return
  if (serverNow() - event.ts > VOICE_MOVE_TTL_S * 1000) return
  const portal = usePortals.getState().portals.find((p) => p.id === event.portalId)
  if (!portal) return
  const sees = portal.channels.some((c) => c.id === channel.id)
  useCall.getState().join({
    ...callTarget(portal, channel, channel.roomId),
    ...(!sees && { guest: channel }),
  })
  // The screen follows only if the user was looking at the call.
  const { view } = useNav.getState()
  if (view.name === 'portal' && view.channelId === event.from) {
    useNav.getState().openPortal(portal.id, channel.id)
  }
  toast(`${event.by} moveu você para ${channel.name}.`, { id: 'voice-move' })
}

/** A note passed at a mesa: kept for the mesa screen, announced when it isn't on screen. */
function onTableNote(note: TableNote) {
  useTables.getState().addNote(note)
  const me = useAuth.getState().profile?.id
  if (!me || note.from.id === me) return
  const { view } = useNav.getState()
  const onScreen = view.name === 'portal' && view.channelId === note.channelId && !inBackground()
  if (onScreen) {
    if (!quiet()) playSound('reply')
    return
  }
  const found = findChannel(note.channelId)
  notifyAttention({
    title: `Bilhete de ${note.from.nickname}`,
    body: note.text,
    sound: 'reply',
    toastId: `note-${note.id}`,
    from: { id: note.from.id, name: note.from.nickname, avatarUrl: note.from.avatarUrl },
    actionLabel: 'Abrir a mesa',
    onClick: () => {
      void window.share.app.show()
      if (found) useNav.getState().openPortal(found.portal.id, note.channelId)
    },
  })
}

/**
 * New messages of a Portal channel (from the Portal's realtime channel, or the
 * user's own for channels only some members see). The server says whom each
 * message mentions, so `@here` without permission does not count.
 */
function onChannelMessages(event: ChannelMessages) {
  const store = usePortals.getState()
  // A channel the user cannot see (or no longer can): nothing to show.
  if (!findChannel(event.channelId)) return
  const me = useAuth.getState().profile?.id
  const seq = Math.max(...event.envelopes.map((e) => e.seq))
  store.bumpChannel(event.channelId, seq)
  for (const envelope of event.envelopes) {
    if (me && event.mentioned?.[envelope.seq]?.includes(me)) {
      store.addMention(event.channelId, envelope.seq)
    }
  }
  loadedChannel(event.channelId)?.receive(event.envelopes)
  for (const envelope of event.envelopes) notifyChannelMessage(event.channelId, envelope)
}

function onPortalEvent(portalId: string, event: PortalEvent) {
  const store = usePortals.getState()
  switch (event.type) {
    case 'messages':
      onChannelMessages(event)
      return
    case 'channels':
    case 'portal':
      void store.refreshPortal(portalId)
      return
    case 'members-presence':
      if (store.members[portalId]) void store.loadMembers(portalId)
      return
    case 'table': {
      if (useTables.getState().details[event.channelId])
        void useTables.getState().load(event.channelId)
      // Tags may have changed: the Mestre sees every character, others only theirs.
      const sheets = useSheets.getState()
      if (sheets.tableCharacters[event.channelId]) void sheets.loadTableCharacters(event.channelId)
      if (sheets.tableSheets[event.channelId]) void sheets.loadTableSheets(event.channelId)
      return
    }
    case 'sheets':
      useSheets.getState().onSheetsEvent(event.channelId)
      return
    case 'vtt':
      useVtt.getState().onItemsEvent(event.channelId, event.sceneId, event.seq)
      return
    case 'vtt-scenes':
      useVtt.getState().onScenesEvent(event.channelId)
      return
    case 'vtt-fog':
      useVtt.getState().onFogReset(event.sceneId)
      return
    case 'typing':
      onTyping(event)
      return
    case 'members':
      void store.refreshPortal(portalId)
      if (store.members[portalId]) void store.loadMembers(portalId)
      return
    case 'voice':
      void store.refreshVoice(portalId)
      for (const delay of VOICE_RECHECK_MS) {
        setTimeout(() => void usePortals.getState().refreshVoice(portalId), delay)
      }
      return
    case 'deleted': {
      const { view, goPortals } = useNav.getState()
      const name = store.portals.find((p) => p.id === portalId)?.name
      store.drop(portalId)
      if (useCall.getState().target?.portalId === portalId) useCall.getState().leave()
      if (view.name === 'portal' && view.portalId === portalId) {
        goPortals()
        toast(name ? `O Portal “${name}” foi apagado.` : 'Este Portal foi apagado.', {
          id: `portal-deleted-${portalId}`,
        })
      }
      return
    }
  }
}

/** Someone is typing in a channel or a Sussurro the user can see. */
function onTyping(signal: TypingSignal) {
  if (signal.from.id === useAuth.getState().profile?.id) return
  if (Date.now() - signal.ts > TYPING_STALE_MS) return
  const known =
    !!findChannel(signal.channelId) ||
    useFriends.getState().threads.some((t) => t.channelId === signal.channelId)
  if (known) setTyping(signal.channelId, signal.from.id, signal.from.nickname)
}

/** Is the user looking at this text channel right now? */
export function viewingChannel(channelId: string): boolean {
  const { view } = useNav.getState()
  return view.name === 'portal' && view.channelId === channelId && !inBackground()
}

function notifyChannelMessage(channelId: string, envelope: ChatEnvelope) {
  const me = useAuth.getState().profile?.id
  if (!me || envelope.from === me || viewingChannel(channelId)) return
  const found = findChannel(channelId)
  if (!found) return
  const loaded = loadedChannel(channelId)
  const notice = chatNotice(envelope, {
    me,
    prefs: usePrefs.getState().notifications,
    messages: loaded?.store.getState().messages ?? [],
  })
  // Reactions need the message to know whose it is; without it, skip them.
  if (!notice || (isChatAction(envelope.event) && !loaded)) return

  const where = `#${found.channel.name} · ${found.portal.name}`
  const open = () => {
    void window.share.app.show()
    useNav.getState().openPortal(found.portal.id, channelId)
    setTimeout(() => loadedChannel(channelId)?.store.getState().setHighlight(notice.messageId), 200)
  }
  notifyAttention({
    // The Windows notification names the channel; the toast says where after the text.
    title: inBackground() ? `${notice.title} em #${found.channel.name}` : notice.title,
    body: notice.body,
    description: `${notice.body.length > 100 ? `${notice.body.slice(0, 100)}…` : notice.body} — ${where}`,
    sound: notice.kind,
    toastId: `channel-${channelId}`,
    from: { id: envelope.from, name: envelope.fromName },
    onClick: open,
  })
}

/** Is the user reading this Sussurro right now? */
export function viewingWhisper(channelId: string): boolean {
  const peer = openWhisperUserId()
  if (!peer || inBackground()) return false
  return useFriends.getState().threads.some((t) => t.channelId === channelId && t.other.id === peer)
}

function notifyWhisper(channelId: string, envelope: ChatEnvelope) {
  const me = useAuth.getState().profile?.id
  if (!me || envelope.from === me || viewingWhisper(channelId)) return
  const loaded = loadedChannel(channelId)
  const notice = chatNotice(envelope, {
    me,
    prefs: usePrefs.getState().notifications,
    messages: loaded?.store.getState().messages ?? [],
  })
  if (!notice || (isChatAction(envelope.event) && !loaded)) return
  // A message request: someone who isn't a friend yet (a thread not listed yet
  // is one too, unless it is with a friend).
  const thread = useFriends.getState().threads.find((t) => t.channelId === channelId)
  const request = thread ? thread.request : !isFriend(envelope.from)
  notifyAttention({
    title: request ? `${notice.title} quer conversar com você` : `${notice.title} sussurrou`,
    body: notice.body,
    sound: notice.kind,
    toastId: `whisper-${channelId}`,
    from: { id: envelope.from, name: envelope.fromName, avatarUrl: thread?.other.avatarUrl },
    onClick: () => {
      void window.share.app.show()
      if (request) useNav.getState().openRequests()
      else useNav.getState().openFriends(envelope.from)
    },
  })
}

function isFriend(userId: string): boolean {
  return useFriends.getState().friends.some((f) => f.id === userId)
}

/** Someone asked to join a Portal the user approves members of. */
function notifyJoinRequest(event: Extract<UserEvent, { type: 'join-request' }>) {
  notifyAttention({
    title: `${event.user.nickname} pediu para entrar`,
    body: `Pedido de entrada em ${event.portalName}.`,
    sound: 'message',
    toastId: `join-request-${event.portalId}-${event.user.id}`,
    from: { id: event.user.id, name: event.user.nickname, avatarUrl: event.user.avatarUrl },
    actionLabel: 'Ver',
    onClick: () => {
      void window.share.app.show()
      useNav.getState().openPortal(event.portalId)
      usePortalUi.getState().set({ settingsTab: 'members' })
    },
  })
}
