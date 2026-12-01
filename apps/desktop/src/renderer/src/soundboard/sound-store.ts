import type { PortalSound } from '@share/shared/soundboard'
import { create } from 'zustand'
import { soundApi } from '@/lib/sound-api'

/** The painel de sons of each Portal the user opened in a call. */
interface SoundsState {
  byPortal: Record<string, PortalSound[]>
  /** Fetches the Portal's sounds (one request at a time per Portal). */
  load: (portalId: string) => Promise<PortalSound[]>
  upsert: (sound: PortalSound) => void
  remove: (portalId: string, soundId: string) => void
}

const loading = new Map<string, Promise<PortalSound[]>>()

export const useSounds = create<SoundsState>()((set, get) => ({
  byPortal: {},
  load: (portalId) => {
    const pending = loading.get(portalId)
    if (pending) return pending
    const request = soundApi
      .list(portalId)
      .then(({ sounds }) => {
        set((s) => ({ byPortal: { ...s.byPortal, [portalId]: sounds } }))
        return sounds
      })
      .catch((error: unknown) => {
        console.warn('[soundboard] sounds not loaded', error)
        // Keep what we had; with nothing yet, show the painel empty, not loading forever.
        const known = get().byPortal[portalId] ?? []
        set((s) => ({ byPortal: { ...s.byPortal, [portalId]: known } }))
        return known
      })
      .finally(() => loading.delete(portalId))
    loading.set(portalId, request)
    return request
  },
  upsert: (sound) =>
    set((s) => {
      const list = s.byPortal[sound.portalId] ?? []
      const known = list.some((x) => x.id === sound.id)
      return {
        byPortal: {
          ...s.byPortal,
          [sound.portalId]: known
            ? list.map((x) => (x.id === sound.id ? sound : x))
            : [...list, sound],
        },
      }
    }),
  remove: (portalId, soundId) =>
    set((s) => ({
      byPortal: {
        ...s.byPortal,
        [portalId]: (s.byPortal[portalId] ?? []).filter((x) => x.id !== soundId),
      },
    })),
}))

/**
 * Who just played a sound, by LiveKit identity, so their tile shows it for a
 * moment (like Discord's emoji over the avatar).
 */
interface SoundFxState {
  byIdentity: Record<string, { emoji: string | null; name: string; at: number }>
  /** How many sounds are playing on this computer now. */
  playing: number
  /** What "Ouvir só para mim" is playing (a sound id, or another key), if anything. */
  previewing: string | null
}

export const useSoundFx = create<SoundFxState>()(() => ({
  byIdentity: {},
  playing: 0,
  previewing: null,
}))

const FX_MS = 2500

export function showSoundFx(identity: string, sound: Pick<PortalSound, 'emoji' | 'name'>) {
  const at = Date.now()
  useSoundFx.setState((s) => ({
    byIdentity: { ...s.byIdentity, [identity]: { emoji: sound.emoji, name: sound.name, at } },
  }))
  setTimeout(() => {
    useSoundFx.setState((s) => {
      if (s.byIdentity[identity]?.at !== at) return s
      const byIdentity = { ...s.byIdentity }
      delete byIdentity[identity]
      return { byIdentity }
    })
  }, FX_MS)
}
