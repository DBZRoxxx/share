import { isChatAction, type ChatEnvelope } from '@share/shared/chat'
import { portalRealtimeChannel, userRealtimeChannel, type PortalEvent } from '@share/shared/portal'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { RealtimeClient } from '@/lib/realtime'
import { playSound } from '@/lib/sounds'
import { inBackground } from '@/room/notify'
import { chatNotice } from '@/room/notify-rules'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { findChannel, usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'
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
    const portals = usePortals.getState()
    void portals.load()

    const client = new RealtimeClient(
      ({ channel, data }) => {
        if (channel === userRealtimeChannel(userId)) {
          void usePortals.getState().load()
          return
        }
        const prefix = portalRealtimeChannel('')
        if (channel.startsWith(prefix))
          onPortalEvent(channel.slice(prefix.length), data as PortalEvent)
      },
      () => {
        void usePortals.getState().load()
        forEachLoadedChannel((c) => c.resync())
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
    const poll = setInterval(() => void usePortals.getState().load(), POLL_MS)

    return () => {
      clearInterval(poll)
      stopSubscribe()
      client.stop()
      closeChannels()
      usePortals.getState().reset()
    }
  }, [userId])
}

function onPortalEvent(portalId: string, event: PortalEvent) {
  const store = usePortals.getState()
  switch (event.type) {
    case 'messages': {
      const seq = Math.max(...event.envelopes.map((e) => e.seq))
      store.bumpChannel(event.channelId, seq)
      loadedChannel(event.channelId)?.receive(event.envelopes)
      for (const envelope of event.envelopes) notifyChannelMessage(event.channelId, envelope)
      return
    }
    case 'channels':
    case 'portal':
      void store.refreshPortal(portalId)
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
