import type { DmThread, RingEndReason } from '@share/shared/social'
import { RoomEvent, type Participant } from 'livekit-client'
import { toast } from 'sonner'
import { create } from 'zustand'
import { playSound } from '@/lib/sounds'
import { socialApi } from '@/lib/social-api'
import { inBackground, notifyNative } from '@/room/notify'
import { useCall, type CallTarget } from '@/stores/call'
import { useFriends } from '@/stores/friends'
import { useNav } from '@/stores/nav'

/**
 * 1:1 calls from a Sussurro. The caller joins the Sussurro's call room and
 * rings; the other side sees "Fulano está te chamando" and joins the same
 * room to answer. Rings end after RING_MS without an answer.
 */

const RING_MS = 30_000

interface Ringing {
  channelId: string
  peerId: string
  name: string
  timer: ReturnType<typeof setTimeout>
}

let outgoing: Ringing | null = null
/** The Sussurro being rung right now (for the "Chamando…" line). */
export const useOutgoingRing = create<{ channelId: string | null }>()(() => ({ channelId: null }))
let incoming: (Ringing & { roomId: string | null; repeat: ReturnType<typeof setInterval> }) | null =
  null

const targetFor = (
  thread: Pick<DmThread, 'channelId' | 'roomId'>,
  peer: { id: string; nickname: string },
): CallTarget => ({
  kind: 'dm',
  portalId: null,
  channelId: thread.channelId,
  roomId: thread.roomId,
  name: peer.nickname,
  place: 'Sussurro',
  peerId: peer.id,
})

function stopOutgoing(reason?: RingEndReason) {
  if (!outgoing) return
  clearTimeout(outgoing.timer)
  if (reason) void socialApi.ringEnd(outgoing.channelId, reason).catch(() => undefined)
  outgoing = null
  useOutgoingRing.setState({ channelId: null })
}

/** Calls the other person of a Sussurro. */
export async function callPeer(thread: DmThread) {
  stopOutgoing('cancelled')
  const peer = thread.other
  useCall.getState().join(targetFor(thread, peer))
  const ring: Ringing = {
    channelId: thread.channelId,
    peerId: peer.id,
    name: peer.nickname,
    timer: setTimeout(() => {
      if (outgoing !== ring) return
      stopOutgoing('missed')
      toast(`${peer.nickname} não atendeu.`)
      if (useCall.getState().target?.channelId === thread.channelId && aloneInCall()) {
        useCall.getState().leave()
      }
    }, RING_MS),
  }
  outgoing = ring
  useOutgoingRing.setState({ channelId: ring.channelId })
  try {
    await socialApi.ring(thread.channelId)
  } catch (error) {
    stopOutgoing()
    toast.error(error instanceof Error ? error.message : 'Não deu para chamar.')
  }
}

function aloneInCall(): boolean {
  const status = useCall.getState().status
  return status.state !== 'connected' || status.room.remoteParticipants.size === 0
}

/** Somebody is calling the user. */
export function onRing(
  channelId: string,
  from: { id: string; nickname: string; avatarUrl: string | null },
) {
  dismissIncoming()
  const thread = useFriends.getState().threads.find((t) => t.channelId === channelId)
  if (!thread) void useFriends.getState().loadThreads()
  const ring = {
    channelId,
    peerId: from.id,
    name: from.nickname,
    roomId: thread?.roomId ?? null,
    timer: setTimeout(() => {
      dismissIncoming()
      toast(`Chamada perdida de ${from.nickname}`, {
        action: { label: 'Abrir', onClick: () => useNav.getState().openFriends(from.id) },
      })
    }, RING_MS),
    repeat: setInterval(() => playSound('join'), 2500),
  }
  incoming = ring
  playSound('join')
  toast(`${from.nickname} está te chamando`, {
    id: `ring-${channelId}`,
    duration: RING_MS,
    description: 'Chamada de voz pelo Sussurro',
    action: { label: 'Atender', onClick: () => void answer() },
    cancel: { label: 'Recusar', onClick: () => decline() },
  })
  // A call gets through even with Windows notifications off in the app's settings.
  if (inBackground()) {
    notifyNative(
      `${from.nickname} está te chamando`,
      'Clique para atender no Tavernly.',
      () => {
        void window.share.app.show()
        void answer()
      },
      { id: from.id, name: from.nickname, avatarUrl: from.avatarUrl },
    )
  }
}

function dismissIncoming() {
  if (!incoming) return
  clearTimeout(incoming.timer)
  clearInterval(incoming.repeat)
  toast.dismiss(`ring-${incoming.channelId}`)
  incoming = null
}

async function answer() {
  const ring = incoming
  if (!ring) return
  dismissIncoming()
  let roomId = ring.roomId
  if (!roomId) {
    await useFriends.getState().loadThreads()
    roomId =
      useFriends.getState().threads.find((t) => t.channelId === ring.channelId)?.roomId ?? null
  }
  if (!roomId) {
    toast.error('Não deu para atender.')
    return
  }
  useCall
    .getState()
    .join(
      targetFor({ channelId: ring.channelId, roomId }, { id: ring.peerId, nickname: ring.name }),
    )
  useNav.getState().openFriends(ring.peerId)
  void socialApi.ringEnd(ring.channelId, 'answered').catch(() => undefined)
}

function decline() {
  const ring = incoming
  if (!ring) return
  dismissIncoming()
  void socialApi.ringEnd(ring.channelId, 'declined').catch(() => undefined)
}

/** The other side ended a ring. */
export function onRingEnd(channelId: string, reason: RingEndReason) {
  if (incoming?.channelId === channelId && (reason === 'cancelled' || reason === 'missed')) {
    const name = incoming.name
    const peerId = incoming.peerId
    dismissIncoming()
    toast(`Chamada perdida de ${name}`, {
      action: { label: 'Abrir', onClick: () => useNav.getState().openFriends(peerId) },
    })
    return
  }
  if (outgoing?.channelId === channelId) {
    const name = outgoing.name
    stopOutgoing()
    if (reason === 'declined') {
      toast(`${name} recusou a chamada.`)
      if (useCall.getState().target?.channelId === channelId && aloneInCall()) {
        useCall.getState().leave()
      }
    }
  }
}

/**
 * Wires call state to rings: the other person joining answers an outgoing
 * ring, and leaving the call before that cancels it.
 */
export function watchRings(): () => void {
  let room: ReturnType<typeof roomOf> = null
  const onJoin = (p: Participant) => {
    if (outgoing && p.identity === outgoing.peerId) stopOutgoing()
  }
  const stop = useCall.subscribe((state, prev) => {
    const next = roomOf(state.status)
    if (next !== room) {
      room?.off(RoomEvent.ParticipantConnected, onJoin)
      room = next
      room?.on(RoomEvent.ParticipantConnected, onJoin)
    }
    if (prev.target && prev.target.channelId !== state.target?.channelId) {
      if (outgoing?.channelId === prev.target.channelId) stopOutgoing('cancelled')
    }
  })
  return () => {
    stop()
    room?.off(RoomEvent.ParticipantConnected, onJoin)
    stopOutgoing()
    dismissIncoming()
  }
}

function roomOf(status: ReturnType<typeof useCall.getState>['status']) {
  return status.state === 'connected' ? status.room : null
}
