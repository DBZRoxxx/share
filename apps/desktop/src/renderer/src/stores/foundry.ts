import { create } from 'zustand'

export type FoundryStatus = 'loading' | 'ready' | 'error'

/**
 * Foundry VTT inside a mesa. The `<webview>` lives in FoundryHost for the whole
 * call (so switching screens does not reload it) and is drawn over the `slot`
 * the mesa's stage provides; without a slot it waits, invisible, where it was.
 */
interface FoundryState {
  slot: HTMLElement | null
  /**
   * The mesa in full screen: cameras in a column on the left, Foundry as big
   * as it gets in the middle, Share's panel on the right.
   */
  fullscreen: boolean
  /** Share's side panel (chat, dice, sheet) closed by the user, by mesa (open by default). */
  asideHidden: Record<string, boolean>
  status: FoundryStatus
  error: string | null
  /** Set by FoundryHost while a webview exists. */
  controls: { reload: () => void; home: () => void } | null
  setSlot: (slot: HTMLElement | null) => void
  setFullscreen: (on: boolean) => void
  setAsideHidden: (channelId: string, hidden: boolean) => void
  setStatus: (status: FoundryStatus, error?: string | null) => void
  setControls: (controls: FoundryState['controls']) => void
}

export const useFoundry = create<FoundryState>()((set) => ({
  slot: null,
  fullscreen: false,
  asideHidden: {},
  status: 'loading',
  error: null,
  controls: null,
  setSlot: (slot) => set({ slot }),
  setFullscreen: (fullscreen) => set({ fullscreen }),
  setAsideHidden: (channelId, hidden) =>
    set((s) => ({ asideHidden: { ...s.asideHidden, [channelId]: hidden } })),
  setStatus: (status, error = null) => set({ status, error }),
  setControls: (controls) => set({ controls }),
}))
