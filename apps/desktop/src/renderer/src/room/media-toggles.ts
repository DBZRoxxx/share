import { useLocalParticipant } from '@livekit/components-react'
import { ATTR_DEAFENED } from '@share/shared'
import type { LocalParticipant } from 'livekit-client'
import { useState } from 'react'
import { toast } from 'sonner'
import { describeMediaError } from '@/lib/devices'
import { CAMERA_CAPTURE, cameraPublishOptions, setMicEnabled } from '@/lib/media'
import { usePrefs } from '@/stores/prefs'

/** Tells the others in the call whether this person is deafened (best effort). */
export function announceDeafened(participant: LocalParticipant, deafened: boolean) {
  participant
    .setAttributes({ [ATTR_DEAFENED]: deafened ? '1' : '' })
    .catch((error: unknown) => console.warn('[call] could not announce deafen', error))
}

export function useMediaToggles() {
  const { localParticipant, isCameraEnabled, isMicrophoneEnabled } = useLocalParticipant()
  const { cameraId, videoCodec } = usePrefs()
  const deafened = usePrefs((s) => s.deafened)
  const [busy, setBusy] = useState<'camera' | 'mic' | 'deafen' | null>(null)
  // A mesa's Espectadores have no mic: deafening must not forget the saved one.
  const mayPublish = localParticipant.permissions?.canPublish !== false

  const setDeafened = (next: boolean) => {
    usePrefs.getState().set({ deafened: next })
    announceDeafened(localParticipant, next)
  }

  const toggleCamera = async () => {
    if (busy) return
    setBusy('camera')
    try {
      await localParticipant.setCameraEnabled(
        !isCameraEnabled,
        { ...CAMERA_CAPTURE, deviceId: cameraId ?? undefined },
        cameraPublishOptions(videoCodec),
      )
    } catch (error) {
      toast.error(describeMediaError(error, 'câmera'))
    } finally {
      setBusy(null)
    }
  }

  const toggleMic = async () => {
    if (busy) return
    setBusy('mic')
    const enable = !isMicrophoneEnabled
    try {
      await setMicEnabled(localParticipant, enable)
      // Saved: the next call (and the next time the app opens) starts this way.
      usePrefs.getState().set({ joinWithMic: enable })
      // Like Discord: speaking again means hearing again.
      if (enable && usePrefs.getState().deafened) setDeafened(false)
    } catch (error) {
      toast.error(describeMediaError(error, 'microfone'))
    } finally {
      setBusy(null)
    }
  }

  /**
   * The headphone button: deafening stops every sound of the call and turns
   * the mic off; undeafening turns the mic back on only if it was on before.
   */
  const toggleDeafen = async () => {
    if (busy) return
    setBusy('deafen')
    try {
      const prefs = usePrefs.getState()
      if (!prefs.deafened) {
        prefs.set({ micBeforeDeafen: mayPublish ? isMicrophoneEnabled : prefs.joinWithMic })
        setDeafened(true)
        if (isMicrophoneEnabled) await setMicEnabled(localParticipant, false)
      } else {
        setDeafened(false)
        if (mayPublish) {
          prefs.set({ joinWithMic: prefs.micBeforeDeafen })
          if (prefs.micBeforeDeafen && !isMicrophoneEnabled) {
            await setMicEnabled(localParticipant, true)
          }
        }
      }
    } catch (error) {
      toast.error(describeMediaError(error, 'microfone'))
    } finally {
      setBusy(null)
    }
  }

  return {
    isCameraEnabled,
    isMicrophoneEnabled,
    deafened,
    toggleCamera,
    toggleMic,
    toggleDeafen,
    busy,
  }
}
