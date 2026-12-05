import { sameHotkey } from '@shared/hotkey-logic'
import type { Hotkey } from '@shared/ipc'
import { usePrefs, type SoundHotkey } from '@/stores/prefs'
import { isBuiltin, type BoardSound } from './builtin-sounds'

/**
 * The painel de sons shortcuts, saved on this computer (prefs). They work
 * globally, through the main process's input hook, while in a Portal voice
 * call: see use-sound-hotkeys.ts.
 */

/** The call's own shortcuts (useShortcuts in call-host.tsx): Ctrl+Shift+letter. */
const CALL_SHORTCUT_KEYS = new Set(['S', 'V', 'M', 'D', 'L'])

/** Why this shortcut can't be a sound's, if it can't. */
export function hotkeyConflict(hotkey: Hotkey): string | null {
  const ptt = usePrefs.getState().audio.pttBinding
  const plain = !hotkey.ctrl && !hotkey.alt && !hotkey.shift && !hotkey.meta
  if (ptt && plain && ptt.kind === hotkey.kind && ptt.code === hotkey.code)
    return `${hotkey.label} já é a tecla do Apertar para falar.`
  const key = hotkey.label.split('+').pop() ?? ''
  if (
    hotkey.kind === 'key' &&
    hotkey.ctrl &&
    hotkey.shift &&
    !hotkey.alt &&
    CALL_SHORTCUT_KEYS.has(key)
  )
    return `${hotkey.label} já é um atalho da chamada.`
  return null
}

/**
 * Gives the sound this shortcut. A shortcut plays one sound: returns the name
 * of the sound that had it, which loses it.
 */
export function bindSoundHotkey(sound: BoardSound, hotkey: Hotkey): string | null {
  const { soundboard, setSoundboard } = usePrefs.getState()
  let previous: string | null = null
  const hotkeys: Record<string, SoundHotkey> = {}
  for (const [id, entry] of Object.entries(soundboard.hotkeys)) {
    if (id !== sound.id && sameHotkey(entry.hotkey, hotkey)) previous = entry.name
    else hotkeys[id] = entry
  }
  hotkeys[sound.id] = {
    hotkey,
    portalId: isBuiltin(sound) ? null : sound.portalId,
    name: sound.name,
    emoji: sound.emoji,
  }
  setSoundboard({ hotkeys })
  return previous
}

export function unbindSoundHotkey(soundId: string) {
  const { soundboard, setSoundboard } = usePrefs.getState()
  if (!(soundId in soundboard.hotkeys)) return
  const { [soundId]: _removed, ...hotkeys } = soundboard.hotkeys
  setSoundboard({ hotkeys })
}

/**
 * The Portal's sound list arrived: keeps the saved names up to date and drops
 * the shortcuts of sounds deleted meanwhile.
 */
export function syncPortalHotkeys(portalId: string, sounds: BoardSound[]) {
  const { soundboard, setSoundboard } = usePrefs.getState()
  const byId = new Map(sounds.map((s) => [s.id, s]))
  let changed = false
  const hotkeys: Record<string, SoundHotkey> = {}
  for (const [id, entry] of Object.entries(soundboard.hotkeys)) {
    if (entry.portalId !== portalId) {
      hotkeys[id] = entry
      continue
    }
    const sound = byId.get(id)
    if (!sound) {
      changed = true
      continue
    }
    if (sound.name !== entry.name || sound.emoji !== entry.emoji) changed = true
    hotkeys[id] = { ...entry, name: sound.name, emoji: sound.emoji }
  }
  if (changed) setSoundboard({ hotkeys })
}
