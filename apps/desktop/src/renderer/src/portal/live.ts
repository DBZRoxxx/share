import { isChatAction, type ChatEnvelope } from '@share/shared/chat'
import { findMentions } from '@share/shared/mentions'
import {
  portalRealtimeChannel,
  userRealtimeChannel,
  type PortalEvent,
  type UserEvent,
} from '@share/shared/portal'
import type { TableNote } from '@share/shared/table'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { RealtimeClient } from '@/lib/realtime'
import { playSound } from '@/lib/sounds'
import { inBackground } from '@/room/notify'
import { chatNotice } from '@/room/notify-rules'
import { useAuth } from '@/stores/auth'
import { onRing, onRingEnd, watchRings } from '@/social/ring'
import { useCall } from '@/stores/call'
import { useFriends } from '@/stores/friends'
import { openWhisperUserId, useNav } from '@/stores/nav'
import { findChannel, usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'
import { useSheets } from '@/stores/sheets'
import { useTables } from '@/stores/tables'
import { useVtt } from '@/stores/vtt'
import { closeChannels, forEachLoadedChannel, loadedChannel } from './channel-chat'

/** Safety net for missed realtime events. */
const POLL_MS = 90_000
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
    const poll = setInterval(refreshAll, POLL_MS)

    return () => {
      clearInterval(poll)
      stopSubscribe()
      client.stop()
      stopRings()
      closeChannels()
      usePortals.getState().reset()
      useFriends.getState().reset()
      useTables.getState().reset()
      useSheets.getState().reset()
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
      const before = new Set(friends.incoming.map((u) => u.id))
      void friends.load().then(() => {
        for (const u of useFriends.getState().incoming) {
          if (before.has(u.id)) continue
          playSound('message')
          toast(`${u.nickname} quer ser seu amigo`, {
            id: `friend-${u.id}`,
            action: { label: 'Ver', onClick: () => useNav.getState().openRequests() },
          })
        }
      })
      return
    }
    case 'dms':
      void friends.loadThreads()
      return
    case 'dm-messages': {
      const seq = Math.max(...event.envelopes.map((e) => e.seq))
      const thread = friends.threads.find((t) => t.channelId === event.channelId)
      // A new Sussurro (or a message request) shows up; answering a request accepts it.
      const answered =
        thread?.request && event.envelopes.some((e) => e.from === useAuth.getState().profile?.id)
      if (!thread || answered) void friends.loadThreads()
      friends.bumpThread(event.channelId, seq)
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
      useTables.getState().addSecretRoll({
        channelId: event.channelId,
        from: event.from.nickname,
        expr: event.expr,
        label: event.label,
        result: event.result,
      })
      return
    case 'character':
      useSheets.getState().onCharacterEvent(event.id, event.channelId, !!event.deleted)
      return
    case 'sheet-published':
      void useSheets.getState().loadTableSheets(event.channelId)
      toast(`Ficha nova em ${event.tableName}: ${event.name}`, {
        id: `sheet-${event.templateId}`,
        description: 'Você já pode criar um personagem com ela no saguão da mesa.',
      })
      return
  }
}

/** A note passed at a mesa: kept for the mesa screen, announced when it isn't on screen. */
function onTableNote(note: TableNote) {
  useTables.getState().addNote(note)
  const me = useAuth.getState().profile?.id
  if (!me || note.from.id === me) return
  const { view } = useNav.getState()
  const onScreen = view.name === 'portal' && view.channelId === note.channelId && !inBackground()
  if (onScreen) {
    playSound('reply')
    return
  }
  const found = findChannel(note.channelId)
  playSound('reply')
  const open = () => {
    void window.share.app.show()
    if (found) useNav.getState().openPortal(found.portal.id, note.channelId)
  }
  if (inBackground() && usePrefs.getState().notifications.desktop) {
    try {
      const n = new Notification(`Bilhete de ${note.from.nickname}`, {
        body: note.text.slice(0, 200),
        tag: `share-note-${note.id}`,
        silent: true,
      })
      n.onclick = open
    } catch {
      // The note waits on the mesa.
    }
    return
  }
  toast(`Bilhete de ${note.from.nickname}`, {
    id: `note-${note.id}`,
    description: note.text.length > 120 ? `${note.text.slice(0, 120)}…` : note.text,
    action: found ? { label: 'Abrir a mesa', onClick: open } : undefined,
  })
}

/**
 * Whether someone else's new message calls the user: `@here`, or their
 * nickname, matched against the Portal's members like the server does (so
 * "@Ana Clara" isn't taken for "@Ana").
 */
function mentionsUser(portalId: string, envelope: ChatEnvelope): boolean {
  const profile = useAuth.getState().profile
  if (!profile || envelope.from === profile.id) return false
  const event = envelope.event
  const text = event.kind === 'text' ? event.text : event.kind === 'file' ? event.text : undefined
  if (!text?.includes('@')) return false
  const members = usePortals.getState().members[portalId]
  const names = members?.map((m) => m.nickname) ?? [profile.nickname]
  const { here, names: found } = findMentions(text, names)
  return (
    here || [...found].some((n) => n.toLocaleLowerCase() === profile.nickname.toLocaleLowerCase())
  )
}

function onPortalEvent(portalId: string, event: PortalEvent) {
  const store = usePortals.getState()
  switch (event.type) {
    case 'messages': {
      const seq = Math.max(...event.envelopes.map((e) => e.seq))
      store.bumpChannel(event.channelId, seq)
      for (const envelope of event.envelopes) {
        if (mentionsUser(portalId, envelope)) store.addMention(event.channelId, envelope.seq)
      }
      loadedChannel(event.channelId)?.receive(event.envelopes)
      for (const envelope of event.envelopes) notifyChannelMessage(event.channelId, envelope)
      return
    }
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
  playSound(notice.kind)
  if (inBackground()) {
    if (!usePrefs.getState().notifications.desktop) return
    try {
      const n = new Notification(`${notice.title} em #${found.channel.name}`, {
        body: notice.body.slice(0, 200),
        tag: `share-channel-${notice.messageId}`,
        silent: true,
      })
      n.onclick = open
    } catch {
      // Notifications unavailable; the unread mark still shows.
    }
    return
  }
  toast(notice.title, {
    id: `channel-${channelId}`,
    description: `${notice.body.length > 100 ? `${notice.body.slice(0, 100)}…` : notice.body} — ${where}`,
    action: { label: 'Abrir', onClick: open },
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
  const open = () => {
    void window.share.app.show()
    useNav.getState().openFriends(envelope.from)
  }
  playSound(notice.kind)
  if (inBackground()) {
    if (!usePrefs.getState().notifications.desktop) return
    try {
      const n = new Notification(`${notice.title} sussurrou`, {
        body: notice.body.slice(0, 200),
        tag: `share-whisper-${notice.messageId}`,
        silent: true,
      })
      n.onclick = open
    } catch {
      // The unread mark still shows.
    }
    return
  }
  toast(`${notice.title} sussurrou`, {
    id: `whisper-${channelId}`,
    description: notice.body.length > 120 ? `${notice.body.slice(0, 120)}…` : notice.body,
    action: { label: 'Abrir', onClick: open },
  })
}
