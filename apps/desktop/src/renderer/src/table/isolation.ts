import {
  canIsolate,
  formatIsolated,
  parseIsolated,
  sameVoiceGroup,
  TABLE_ISOLATED_ATTR,
} from '@share/shared/table'
import { RoomEvent, Track, type LocalParticipant, type Room } from 'livekit-client'
import { useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { useIsolatedIds, useIsolation } from '@/stores/isolation'
import { useTables } from '@/stores/tables'

const RETRY_MS = 5000

type TrackPermission = NonNullable<
  Parameters<LocalParticipant['setTrackSubscriptionPermissions']>[1]
>[number]

/**
 * The Mestre muting Jogadores at a mesa, for the whole call (whatever screen is
 * open). The muted Jogadores hear only one another; the Mestre and everyone
 * else hear only those not muted, like two rooms in one.
 *
 * The list lives on the Mestre's own participant (`share.isolated`), trusted
 * only there: the mesa (from the server) says who the Mestre is. Hearing is cut
 * where it cannot be undone by the listener: each person lets only their own
 * group subscribe to their microphone and screen audio (the other group still
 * sees their camera and screen). `AudioRenderer` also stops playing the other
 * group at once, before the server catches up.
 */
export function useTableIsolation(room: Room, channelId: string | null) {
  const table = useTables((s) => (channelId ? s.details[channelId] : undefined))
  const loaded = !!table
  const mestres = useMemo(
    () => (table?.members ?? []).filter((m) => m.tag === 'mestre').map((m) => m.userId),
    [table],
  )
  const mestresKey = mestres.join(',')
  const jogadoresKey = useMemo(
    () =>
      (table?.members ?? [])
        .filter((m) => m.tag === 'jogador')
        .map((m) => m.userId)
        .join(','),
    [table],
  )
  const iAmMestre = canIsolate(table?.me ?? null)
  /** The last list asked for: the server may not have answered yet. */
  const asked = useRef<string | null>(null)
  const mine = useIsolation((s) => (channelId ? (s.mine[channelId] ?? '') : ''))

  // The mesa may not be open on screen (another screen during the call).
  useEffect(() => {
    if (!channelId || loaded) return
    // Without the mesa nobody knows who the Mestre is: keep trying.
    const load = () => void useTables.getState().load(channelId)
    load()
    const timer = setInterval(load, RETRY_MS)
    return () => clearInterval(timer)
  }, [channelId, loaded])

  // The Mestre puts their list on their participant (again after reconnecting),
  // only with who is still a Jogador at the mesa; anyone else clears it.
  useEffect(() => {
    if (!channelId || !loaded) return
    if (!iAmMestre) useIsolation.getState().clearMine(channelId)
    const jogadores = new Set(jogadoresKey.split(','))
    const value = iAmMestre
      ? formatIsolated(parseIsolated(mine).filter((id) => jogadores.has(id)))
      : ''
    const lp = room.localParticipant
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const send = (told: boolean) => {
      if (stopped) return
      const current = lp.attributes[TABLE_ISOLATED_ATTR] ?? ''
      if (current === value && (asked.current ?? value) === value) return
      asked.current = value
      lp.setAttributes({ [TABLE_ISOLATED_ATTR]: value }).catch((error: unknown) => {
        console.error('[isolation] could not update the muted list', error)
        if (stopped) return
        if (!told && iAmMestre) {
          toast.error('Não deu para mudar quem está mutado. Tentando de novo…', {
            id: 'isolation-failed',
          })
        }
        timer = setTimeout(() => send(true), RETRY_MS)
      })
    }
    send(false)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [room, channelId, loaded, iAmMestre, mine, jogadoresKey])

  // Everyone reads who is muted from the Mestre's participant.
  useEffect(() => {
    if (!channelId) return
    const trusted = new Set(mestresKey.split(',').filter(Boolean))
    const sync = () => {
      const ids: string[] = []
      for (const p of [room.localParticipant, ...room.remoteParticipants.values()]) {
        if (trusted.has(p.identity)) ids.push(...parseIsolated(p.attributes[TABLE_ISOLATED_ATTR]))
      }
      useIsolation.getState().setActive(channelId, ids.filter((id) => !trusted.has(id)).join(','))
    }
    sync()
    room
      .on(RoomEvent.ParticipantAttributesChanged, sync)
      .on(RoomEvent.ParticipantConnected, sync)
      .on(RoomEvent.ParticipantDisconnected, sync)
      .on(RoomEvent.Reconnected, sync)
    return () => {
      room
        .off(RoomEvent.ParticipantAttributesChanged, sync)
        .off(RoomEvent.ParticipantConnected, sync)
        .off(RoomEvent.ParticipantDisconnected, sync)
        .off(RoomEvent.Reconnected, sync)
      useIsolation.getState().setActive(null, '')
    }
  }, [room, channelId, mestresKey])

  // Who may subscribe to what this person publishes.
  const isolated = useIsolatedIds()
  const restricted = useRef(false)
  useEffect(() => {
    const apply = () => {
      const lp = room.localParticipant
      if (isolated.size === 0) {
        if (restricted.current) lp.setTrackSubscriptionPermissions(true, [])
        restricted.current = false
        return
      }
      const video = [...lp.trackPublications.values()]
        .filter((pub) => pub.kind === Track.Kind.Video)
        .map((pub) => pub.trackSid)
        .filter(Boolean)
      const perms: TrackPermission[] = [...room.remoteParticipants.values()].map((p) =>
        sameVoiceGroup(lp.identity, p.identity, isolated)
          ? { participantIdentity: p.identity, allowAll: true }
          : { participantIdentity: p.identity, allowAll: false, allowedTrackSids: video },
      )
      lp.setTrackSubscriptionPermissions(false, perms)
      restricted.current = true
    }
    apply()
    room
      .on(RoomEvent.ParticipantConnected, apply)
      .on(RoomEvent.LocalTrackPublished, apply)
      .on(RoomEvent.LocalTrackUnpublished, apply)
      .on(RoomEvent.Reconnected, apply)
    return () => {
      room
        .off(RoomEvent.ParticipantConnected, apply)
        .off(RoomEvent.LocalTrackPublished, apply)
        .off(RoomEvent.LocalTrackUnpublished, apply)
        .off(RoomEvent.Reconnected, apply)
    }
  }, [room, isolated])
}
