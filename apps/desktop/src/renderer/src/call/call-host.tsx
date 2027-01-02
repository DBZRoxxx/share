import { RoomContext } from '@livekit/components-react'
import { ATTR_DEAFENED, parseParticipantMeta } from '@share/shared'
import type { ChatEnvelope } from '@share/shared/chat'
import type { ResumeState } from '@shared/ipc'
import {
  DisconnectReason,
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteParticipant,
  type RemoteTrackPublication,
} from 'livekit-client'
import { useEffect, useRef, type ReactNode } from 'react'
import { toast } from 'sonner'
import { useRoomAudio } from '@/audio/use-room-audio'
import { setChatAuth } from '@/lib/chat-api'
import { CAMERA_CAPTURE, cameraPublishOptions, ROOM_OPTIONS, setMicEnabled } from '@/lib/media'
import { portalApi } from '@/lib/portal-api'
import { AudioOverlay } from '@/music/audio-overlay'
import { takeMusicSnapshot, type MusicSnapshot } from '@/music/music-store'
import { useMusicTransport } from '@/music/use-music'
import { WatchPip } from '@/music/watch-pip'
import { YtPlayerHost } from '@/music/yt-player'
import { AudioRenderer } from '@/room/audio-renderer'
import { useChat } from '@/room/chat-store'
import { announceDeafened, useMediaToggles } from '@/room/media-toggles'
import { displayName } from '@/room/media-tile'
import { notifyPresence } from '@/room/notify'
import { tileKey, useRoomUi } from '@/room/room-ui'
import { ScreenPicker } from '@/room/screen-picker'
import { ScreenShareController } from '@/room/screen-share'
import { useChatTransport } from '@/room/use-chat'
import { useProfileSync } from '@/room/use-profile-sync'
import { useSoundHotkeys } from '@/soundboard/use-sound-hotkeys'
import { useSoundboardTransport } from '@/soundboard/use-soundboard'
import { useAvatars, useAvatarSync } from '@/stores/avatars'
import { useCall, type CallTarget } from '@/stores/call'
import { isLive } from '@/stores/live-layout'
import { usePrefs } from '@/stores/prefs'
import { useSettingsUi } from '@/stores/settings-ui'
import { setResumeProvider } from '@/stores/update'
import { useTableIsolation } from '@/table/isolation'
import { AccountError } from '@/lib/account-api'
import { playSelfPresence } from '@/lib/sounds'
import { useSpeakingWatcher } from './speaking'
import { useStreamThumbnails } from './stream-thumbnails'

/** The room chat is cached locally and on the server; nothing to carry over. */
const NO_CHAT_SEED: ChatEnvelope[] = []

/** Participant attribute announcing an update in progress. */
const ATTR_STATUS = 'share.status'
const UPDATE_REJOIN_WINDOW_MS = 90_000

function disconnectMessage(reason: DisconnectReason | undefined): string | null {
  switch (reason) {
    case DisconnectReason.CLIENT_INITIATED:
      return null
    case DisconnectReason.DUPLICATE_IDENTITY:
      return 'Você entrou neste canal de voz em outro lugar.'
    case DisconnectReason.PARTICIPANT_REMOVED:
      return 'Você foi removido do canal de voz.'
    case DisconnectReason.ROOM_DELETED:
      return 'O canal de voz foi encerrado.'
    default:
      return 'A conexão com o canal de voz caiu.'
  }
}

async function resumeScreenShare(
  controller: ScreenShareController,
  screen: NonNullable<ResumeState['screen']>,
) {
  const reopenPicker = () => useRoomUi.getState().setPickerOpen(true)
  try {
    const sources = await window.share.capture.getSources()
    if (!sources.some((s) => s.id === screen.sourceId)) {
      toast('Escolha de novo o que compartilhar', {
        description: `“${screen.sourceName}” não está mais aberto.`,
        action: { label: 'Compartilhar', onClick: reopenPicker },
      })
      return
    }
    await controller.start({ ...screen, codec: usePrefs.getState().videoCodec })
  } catch (error) {
    console.error('[call] could not resume screen share', error)
    toast.error('Não foi possível voltar a compartilhar a tela.', {
      action: { label: 'Escolher', onClick: reopenPicker },
    })
  }
}

/**
 * Owns the voice call for the whole app: connects to the target channel's
 * LiveKit room, keeps the room's chat, music, audio and screen share running
 * whatever screen is open, and provides the room to the voice channel view.
 */
export function CallHost({ children }: { children: ReactNode }) {
  const target = useCall((s) => s.target)
  const attempt = useCall((s) => s.attempt)
  const status = useCall((s) => s.status)
  // What was playing when the last connection ended ("Tentar de novo").
  const musicCarry = useRef<MusicSnapshot | null>(null)

  const channelId = target?.channelId ?? null
  useEffect(() => {
    const call = useCall.getState()
    const current = call.target
    if (!current || current.channelId !== channelId) return
    const resume = call.resume
    useCall.setState({ resume: null })
    useRoomUi.getState().reset()
    useChat.getState().reset()
    const musicSeed = resume?.music ?? musicCarry.current
    musicCarry.current = null
    if (resume) {
      useRoomUi.setState({ layout: resume.layout, spotlightKey: resume.spotlightKey })
    }
    const prefs = usePrefs.getState()
    const room = new Room({
      ...ROOM_OPTIONS,
      audioOutput: prefs.speakerId ? { deviceId: prefs.speakerId } : undefined,
    })
    const controller = new ScreenShareController(room)
    let cancelled = false
    const isCurrent = () => !cancelled && useCall.getState().target?.channelId === current.channelId

    room.on(RoomEvent.Disconnected, (reason) => {
      if (!isCurrent()) return
      // Someone with Mover membros took them out (or they left the Portal): the call is over.
      if (reason === DisconnectReason.PARTICIPANT_REMOVED && current.kind === 'portal') {
        useCall.getState().leave()
        toast(`Você foi desconectado de ${current.name}.`)
        return
      }
      const message = disconnectMessage(reason)
      if (message) {
        playSelfPresence(false)
        useCall.setState({ status: { state: 'disconnected', message } })
      }
    })
    room.on(RoomEvent.Reconnecting, () => useCall.setState({ reconnecting: true }))
    room.on(RoomEvent.Reconnected, () => useCall.setState({ reconnecting: false }))

    void (async () => {
      try {
        const res = await portalApi.voiceToken(current.channelId)
        if (!isCurrent()) return
        setChatAuth({
          roomId: res.roomId,
          token: res.token,
          refresh: async () => (await portalApi.voiceToken(current.channelId, true)).token,
        })
        await room.connect(res.url, res.token)
        if (!isCurrent()) return
        // With webAudioMix, `audioOutput` above only reaches the <audio>
        // elements; the AudioContext that actually plays needs the switch.
        if (prefs.speakerId) {
          room
            .switchActiveDevice('audiooutput', prefs.speakerId)
            .catch((error: unknown) => console.error('[call] could not set the speakers', error))
        }
        useCall.setState({
          status: { state: 'connected', room, controller, musicSeed },
          reconnecting: false,
        })
        // Like Discord: the user hears themselves join, once really in.
        playSelfPresence(true)

        // A mesa's Espectadores join without publishing anything.
        const mayPublish = room.localParticipant.permissions?.canPublish !== false
        // The mic as the user last left it; deafened (saved too), it stays off
        // until undeafening gives it back.
        const withMic = mayPublish && !prefs.deafened && (resume ? resume.mic : prefs.joinWithMic)
        const withCamera = mayPublish && (resume ? resume.camera : prefs.joinWithCamera)
        if (withMic) {
          setMicEnabled(room.localParticipant, true).catch(() =>
            toast.error('Não foi possível ligar o microfone.'),
          )
        }
        if (withCamera) {
          room.localParticipant
            .setCameraEnabled(
              true,
              { ...CAMERA_CAPTURE, deviceId: prefs.cameraId ?? undefined },
              cameraPublishOptions(prefs.videoCodec),
            )
            .catch(() => toast.error('Não foi possível ligar a câmera.'))
        }
        if (mayPublish && resume?.screen) void resumeScreenShare(controller, resume.screen)
      } catch (error) {
        if (!isCurrent()) return
        console.error('[call] connect failed', error)
        const message =
          error instanceof AccountError && error.status === 404
            ? 'Este canal de voz não existe mais.'
            : error instanceof Error
              ? error.message
              : 'Erro desconhecido ao entrar no canal de voz.'
        useCall.setState({ status: { state: 'error', message } })
      }
    })()

    return () => {
      cancelled = true
      setChatAuth(null)
      controller.dispose()
      void room.disconnect()
      void portalApi.leftVoice(current.channelId).catch(() => undefined)
    }
  }, [channelId, attempt])

  const connected = status.state === 'connected' ? status : null
  return (
    <RoomContext.Provider value={connected?.room}>
      {connected && target && (
        <CallSession
          key={target.channelId}
          target={target}
          room={connected.room}
          controller={connected.controller}
          chatSeed={NO_CHAT_SEED}
          musicSeed={connected.musicSeed}
          onMusicCarry={(snapshot) => (musicCarry.current = snapshot)}
        />
      )}
      {children}
    </RoomContext.Provider>
  )
}

/** Everything that runs while connected, whatever screen is open. */
function CallSession({
  target,
  room,
  controller,
  chatSeed,
  musicSeed,
  onMusicCarry,
}: {
  target: CallTarget
  room: Room
  controller: ScreenShareController
  chatSeed: ChatEnvelope[]
  musicSeed: unknown
  onMusicCarry: (snapshot: MusicSnapshot | null) => void
}) {
  useRoomToasts(room)
  useAvatarSync(room)
  useProfileSync(room)
  useShortcuts(controller)
  useChatTransport(room, target.roomId, chatSeed)
  const tableId = target.channelKind === 'table' ? target.channelId : null
  useMusicTransport(room, target.roomId, tableId, musicSeed, onMusicCarry)
  useSoundboardTransport(room, target.portalId)
  useSoundHotkeys(target.portalId)
  useResumeProvider(target, room, controller)
  useRoomAudio(room)
  useSpeakingWatcher(room)
  useVoiceStateAnnounce(target, room)
  useStreamThumbnails(target, room)
  useTableIsolation(room, tableId)

  // Deafened from before (an earlier call, or the last time the app ran):
  // tell this one, after the announce above listens.
  useEffect(() => {
    if (usePrefs.getState().deafened) announceDeafened(room.localParticipant, true)
  }, [room])

  // The app-wide settings dialog shows this call's devices while connected.
  useEffect(() => {
    useSettingsUi.setState({ room })
    return () => useSettingsUi.setState({ room: null })
  }, [room])

  // The tray shows where the user is and offers to leave.
  useEffect(() => {
    void window.share.app.setRoom(target.roomId, `${target.name} · ${target.place}`)
  }, [target.roomId, target.name, target.place])
  useEffect(() => () => void window.share.app.setRoom(null), [])

  return (
    <>
      <AudioRenderer />
      <YtPlayerHost />
      <AudioOverlay />
      <WatchPip />
      <ScreenPicker controller={controller} />
    </>
  )
}

/** Lets an update capture where the user is, so they come back to the same state. */
function useResumeProvider(target: CallTarget, room: Room, controller: ScreenShareController) {
  useEffect(
    () =>
      setResumeProvider(async () => {
        const share = controller.getState()
        const ui = useRoomUi.getState()
        const state: ResumeState = {
          roomId: target.roomId,
          portalId: target.portalId ?? undefined,
          channelId: target.channelId,
          camera: room.localParticipant.isCameraEnabled,
          mic: room.localParticipant.isMicrophoneEnabled,
          screen:
            share.status === 'live'
              ? {
                  sourceId: share.request.sourceId,
                  sourceKind: share.request.sourceKind,
                  sourceName: share.request.sourceName,
                  quality: share.request.quality,
                  audio: share.request.audio,
                }
              : null,
          layout: ui.layout,
          spotlightKey: ui.spotlightKey,
          // The chat is cached locally and on the server.
          chat: [],
          music: takeMusicSnapshot(),
        }
        // Tell the others before the connection drops (best effort, short wait).
        await Promise.race([
          room.localParticipant.setAttributes({ [ATTR_STATUS]: 'updating' }),
          new Promise((resolve) => setTimeout(resolve, 800)),
        ]).catch(() => undefined)
        return state
      }),
    [target, room, controller],
  )
}

/** Who joined or left, with their photo for the Windows notification. */
function presenceOf(p: Participant) {
  return {
    identity: p.identity,
    name: displayName(p),
    // The metadata first: the avatar store may not have caught this join yet.
    avatarUrl:
      parseParticipantMeta(p.metadata)?.avatarUrl ?? useAvatars.getState().urls[p.identity] ?? null,
  }
}

function useRoomToasts(room: Room) {
  const toggleSpotlight = useRoomUi((s) => s.toggleSpotlight)

  useEffect(() => {
    // Someone applying an update leaves and comes back seconds later: say so
    // instead of announcing a leave and a join.
    const updating = new Map<string, number>()
    // ...and whose restored screen share is not news.
    const returned = new Map<string, number>()
    const joined = (p: RemoteParticipant) => {
      const since = updating.get(p.identity)
      updating.delete(p.identity)
      if (since && Date.now() - since < UPDATE_REJOIN_WINDOW_MS) {
        returned.set(p.identity, Date.now())
        toast(`${displayName(p)} voltou (app atualizado)`, { id: `updating-${p.identity}` })
      } else if (notifyPresence(presenceOf(p), true)) {
        toast(`${displayName(p)} entrou na voz`)
      }
    }
    const left = (p: RemoteParticipant) => {
      if (p.attributes[ATTR_STATUS] === 'updating') {
        updating.set(p.identity, Date.now())
        toast(`${displayName(p)} está atualizando o app…`, { id: `updating-${p.identity}` })
        return
      }
      if (notifyPresence(presenceOf(p), false)) toast(`${displayName(p)} saiu da voz`)
    }
    const published = (pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (pub.source !== Track.Source.ScreenShare) return
      const back = returned.get(p.identity)
      if (back && Date.now() - back < 20_000) return
      toast(`${displayName(p)} começou a compartilhar a tela`, {
        action: {
          label: 'Destacar',
          onClick: () => toggleSpotlight(tileKey(p as Participant, Track.Source.ScreenShare)),
        },
      })
    }
    room
      .on(RoomEvent.ParticipantConnected, joined)
      .on(RoomEvent.ParticipantDisconnected, left)
      .on(RoomEvent.TrackPublished, published)
    return () => {
      room
        .off(RoomEvent.ParticipantConnected, joined)
        .off(RoomEvent.ParticipantDisconnected, left)
        .off(RoomEvent.TrackPublished, published)
    }
  }, [room, toggleSpotlight])
}

function useShortcuts(controller: ScreenShareController) {
  const media = useMediaToggles()
  const { toggleCamera, toggleMic, toggleDeafen } = media

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.repeat) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable="true"]')) return
      const ui = useRoomUi.getState()
      switch (e.key.toLowerCase()) {
        case 's':
          if (controller.getState().status === 'live') void controller.stop()
          else ui.setPickerOpen(true)
          break
        case 'v':
          void toggleCamera()
          break
        case 'm':
          void toggleMic()
          break
        case 'd':
          void toggleDeafen()
          break
        case 'l':
          // Modo Live keeps everyone where the user pinned them.
          if (isLive(useCall.getState().target?.channelId)) return
          ui.setLayout(ui.layout === 'grid' ? 'spotlight' : 'grid')
          break
        default:
          return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [controller, toggleCamera, toggleMic, toggleDeafen])
}

/** How long to wait after a change before telling the Portal (toggles come in bursts). */
const VOICE_STATE_DEBOUNCE_MS = 700

/**
 * Turning the microphone, camera or screen on or off tells the Portal, so the
 * list under each voice channel (and mesa) shows it to everyone, like Discord.
 */
function useVoiceStateAnnounce(target: CallTarget, room: Room) {
  useEffect(() => {
    if (target.kind !== 'portal') return
    let timer: ReturnType<typeof setTimeout> | null = null
    const announce = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void portalApi.voiceState(target.channelId).catch(() => undefined)
      }, VOICE_STATE_DEBOUNCE_MS)
    }
    const onMute = (_: unknown, participant: Participant) => {
      if (participant === room.localParticipant) announce()
    }
    // Deafening is a participant attribute.
    const onAttributes = (changed: Record<string, string>, participant: Participant) => {
      if (participant === room.localParticipant && ATTR_DEAFENED in changed) announce()
    }
    room.on(RoomEvent.LocalTrackPublished, announce)
    room.on(RoomEvent.LocalTrackUnpublished, announce)
    room.on(RoomEvent.TrackMuted, onMute)
    room.on(RoomEvent.TrackUnmuted, onMute)
    room.on(RoomEvent.ParticipantAttributesChanged, onAttributes)
    return () => {
      if (timer) clearTimeout(timer)
      room.off(RoomEvent.LocalTrackPublished, announce)
      room.off(RoomEvent.LocalTrackUnpublished, announce)
      room.off(RoomEvent.TrackMuted, onMute)
      room.off(RoomEvent.TrackUnmuted, onMute)
      room.off(RoomEvent.ParticipantAttributesChanged, onAttributes)
    }
  }, [target.kind, target.channelId, room])
}
