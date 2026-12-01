import {
  SOUND_BURST,
  SOUND_BURST_WINDOW_MS,
  TOPIC_SOUNDBOARD,
  createBurstGate,
  isBuiltinSoundId,
  parseSoundboardMessage,
  type PortalSound,
  type SoundboardMessage,
} from '@share/shared/soundboard'
import type { Room } from 'livekit-client'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { usePrefs } from '@/stores/prefs'
import { BUILTIN_SOUNDS, builtinSound, isBuiltin, type BoardSound } from './builtin-sounds'
import {
  forgetSound,
  playBoardSound,
  prefetchSounds,
  previewBoardSound,
  soundBuffer,
  stopAllSounds,
  stopPreview,
} from './sound-player'
import { showSoundFx, useSoundFx, useSounds } from './sound-store'

/**
 * The painel de sons in a Portal call. Pressing a sound sends its id to the
 * room over LiveKit (topic `share.soundboard`); every app, the sender's
 * included, plays it from its own copy of the file. Nothing goes through
 * anyone's microphone, so each person's painel volume (and silencing
 * someone) works on their own computer only, and noise suppression never
 * eats the sound.
 */

let current: { room: Room; portalId: string } | null = null
/** What this app lets itself send. */
const sendGate = createBurstGate()

/** Plays what someone in the room pressed, unless they are too fast or silenced here (or I'm deafened). */
async function receive(portalId: string, sender: string, msg: SoundboardMessage) {
  const prefs = usePrefs.getState()
  if (!prefs.soundboard.enabled || prefs.deafened || prefs.peerAudio[sender]?.muted) return
  const find = (list: PortalSound[] | undefined) => list?.find((s) => s.id === msg.soundId)
  // A default sound (unknown when a newer app sent it), or one of the Portal;
  // added after we loaded the painel, it takes fetching the list again.
  const sound: BoardSound | undefined = isBuiltinSoundId(msg.soundId)
    ? builtinSound(msg.soundId)
    : (find(useSounds.getState().byPortal[portalId]) ??
      find(await useSounds.getState().load(portalId)))
  if (!sound) return
  showSoundFx(sender, sound)
  await playBoardSound(sound)
}

/** Renders the default sounds once the call has settled, so the first press is instant. */
function warmBuiltins() {
  for (const sound of BUILTIN_SOUNDS) {
    soundBuffer(sound).catch((error: unknown) => console.warn('[soundboard]', sound.id, error))
  }
}

/** Keeps the painel de sons of the call's Portal working while mounted. */
export function useSoundboardTransport(room: Room, portalId: string | null) {
  useEffect(() => {
    if (!portalId) return
    let disposed = false
    // Receivers allow a little more than senders: messages can arrive bunched up.
    const gate = createBurstGate(SOUND_BURST + 1, SOUND_BURST_WINDOW_MS)
    current = { room, portalId }
    void useSounds
      .getState()
      .load(portalId)
      .then((sounds) => (disposed ? undefined : prefetchSounds(sounds)))
    const warm = setTimeout(warmBuiltins, 3000)
    room.registerTextStreamHandler(TOPIC_SOUNDBOARD, (reader, { identity }) => {
      void reader.readAll().then((raw) => {
        const msg = parseSoundboardMessage(raw)
        if (!msg || disposed || msg.portalId !== portalId || !gate.take(identity)) return
        receive(portalId, identity, msg).catch((error: unknown) =>
          console.warn('[soundboard] could not play', error),
        )
      })
    })
    return () => {
      disposed = true
      clearTimeout(warm)
      room.unregisterTextStreamHandler(TOPIC_SOUNDBOARD)
      if (current?.room === room) current = null
      stopAllSounds()
    }
  }, [room, portalId])
}

export const soundboard = {
  /** The call's Portal, when the painel is available. */
  portalId: () => current?.portalId ?? null,

  /** Plays the sound for everyone in the call. False when it didn't go (too fast, not in a call). */
  play(sound: BoardSound): boolean {
    const at = current
    if (!at || (!isBuiltin(sound) && at.portalId !== sound.portalId)) {
      toast.error('Entre numa voz do Portal para tocar sons.')
      return false
    }
    const wait = sendGate.wait('me')
    if (wait > 0) {
      toast('Calma aí!', {
        id: 'soundboard-wait',
        description: `Espere ${Math.ceil(wait / 1000)} s para tocar outro som.`,
      })
      return false
    }
    sendGate.take('me')
    const message: SoundboardMessage = {
      v: 1,
      t: 'play',
      portalId: at.portalId,
      soundId: sound.id,
    }
    if (at.room.remoteParticipants.size > 0) {
      at.room.localParticipant
        .sendText(JSON.stringify(message), { topic: TOPIC_SOUNDBOARD })
        .catch((error: unknown) => console.warn('[soundboard] send failed', error))
    }
    showSoundFx(at.room.localParticipant.identity, sound)
    if (usePrefs.getState().soundboard.enabled && !usePrefs.getState().deafened) {
      playBoardSound(sound).catch((error: unknown) => {
        console.warn('[soundboard] could not play', error)
        toast.error(error instanceof Error ? error.message : 'Não deu para tocar o som.')
      })
    }
    return true
  },

  /**
   * "Ouvir só para mim": plays the sound only here (the previous preview
   * stops), or stops it when it is the one playing.
   */
  togglePreview(sound: BoardSound) {
    if (useSoundFx.getState().previewing === sound.id) return stopPreview()
    previewBoardSound(sound).catch((error: unknown) =>
      toast.error(error instanceof Error ? error.message : 'Não deu para tocar o som.'),
    )
  },

  /** A sound was deleted: nobody plays it from the cache any more. */
  forget: forgetSound,
}
