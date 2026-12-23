import type { Participant, Track } from 'livekit-client'
import { useEffect } from 'react'
import { create } from 'zustand'

export type LayoutMode = 'grid' | 'spotlight'
export type SidePanel = 'chat'

/** Stage key of the watch party tile (the room's YouTube video). */
export const WATCH_KEY = 'watch-party'

/** Stable key for a participant's track slot, e.g. `abc123:screen_share`. */
export function tileKey(participant: Participant, source: Track.Source): string {
  return `${participant.identity}:${source}`
}

interface RoomUiState {
  layout: LayoutMode
  /** Tile shown big in spotlight mode (null = first screen share). */
  spotlightKey: string | null
  /** The call's chat on the right, or null when closed. */
  panel: SidePanel | null
  /** The music and watch party panel, docked beside the stage. */
  musicOpen: boolean
  pickerOpen: boolean
  poppedOut: Record<string, true>

  reset: () => void
  setLayout: (layout: LayoutMode) => void
  toggleSpotlight: (key: string) => void
  setPanel: (panel: SidePanel | null) => void
  /** Opens the tab, or closes the panel if that tab is already showing. */
  togglePanel: (panel: SidePanel) => void
  setMusicOpen: (open: boolean) => void
  toggleMusic: () => void
  setPickerOpen: (open: boolean) => void
  setPoppedOut: (key: string, popped: boolean) => void
}

const initial = {
  layout: 'grid' as LayoutMode,
  spotlightKey: null,
  panel: null as SidePanel | null,
  musicOpen: false,
  pickerOpen: false,
  poppedOut: {},
}

export const useRoomUi = create<RoomUiState>()((set) => ({
  ...initial,
  reset: () => set(initial),
  setLayout: (layout) => set({ layout }),
  toggleSpotlight: (key) =>
    set((s) =>
      s.layout === 'spotlight' && s.spotlightKey === key
        ? { layout: 'grid', spotlightKey: null }
        : { layout: 'spotlight', spotlightKey: key },
    ),
  setPanel: (panel) => set({ panel }),
  togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  setMusicOpen: (musicOpen) => set({ musicOpen }),
  toggleMusic: () => set((s) => ({ musicOpen: !s.musicOpen })),
  setPickerOpen: (pickerOpen) => set({ pickerOpen }),
  setPoppedOut: (key, popped) =>
    set((s) => {
      const poppedOut = { ...s.poppedOut }
      if (popped) poppedOut[key] = true
      else delete poppedOut[key]
      return { poppedOut }
    }),
}))

/**
 * How many call stages are on screen. Kept apart from `useRoomUi`, which a new
 * call resets: the watch party moves to a corner player while this is 0.
 */
export const useStageViews = create<{ count: number }>(() => ({ count: 0 }))

/** Counts the calling component as a call stage on screen while it is mounted. */
export function useStageOnScreen() {
  useEffect(() => {
    useStageViews.setState((s) => ({ count: s.count + 1 }))
    return () => useStageViews.setState((s) => ({ count: s.count - 1 }))
  }, [])
}
