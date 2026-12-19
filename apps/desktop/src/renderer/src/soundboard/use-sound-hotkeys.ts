import { isBuiltinSoundId } from '@share/shared/soundboard'
import { useEffect } from 'react'
import { usePrefs } from '@/stores/prefs'
import { builtinSound } from './builtin-sounds'
import { syncPortalHotkeys } from './sound-hotkeys'
import { useSounds } from './sound-store'
import { soundboard } from './use-soundboard'

/**
 * Plays the painel de sons by keyboard while in a Portal voice call, even with
 * Tavernly in the notification area or another app in focus: the main process
 * watches the shortcuts (only those of this Portal's sounds and the default
 * ones) and says which one fired.
 */
export function useSoundHotkeys(portalId: string | null) {
  const hotkeys = usePrefs((s) => s.soundboard.hotkeys)
  const portalSounds = useSounds((s) => (portalId ? s.byPortal[portalId] : undefined))

  // Renamed and deleted sounds follow the Portal's list.
  useEffect(() => {
    if (portalId && portalSounds) syncPortalHotkeys(portalId, portalSounds)
  }, [portalId, portalSounds])

  useEffect(() => {
    if (!portalId) return
    const bindings = Object.entries(hotkeys)
      .filter(([, entry]) => entry.portalId === null || entry.portalId === portalId)
      .map(([id, entry]) => ({ id, hotkey: entry.hotkey }))
    void window.share.soundHotkeys.configure({ active: bindings.length > 0, bindings })
  }, [portalId, hotkeys])

  // Leaving the call stops the hook (kept apart so editing a shortcut doesn't restart it).
  useEffect(() => {
    if (!portalId) return
    return () => void window.share.soundHotkeys.configure({ active: false, bindings: [] })
  }, [portalId])

  useEffect(() => {
    if (!portalId) return
    return window.share.soundHotkeys.onFire((id) => {
      const sound = isBuiltinSoundId(id)
        ? builtinSound(id)
        : useSounds.getState().byPortal[portalId]?.find((s) => s.id === id)
      if (sound) soundboard.play(sound)
    })
  }, [portalId])
}
