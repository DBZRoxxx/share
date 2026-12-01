import { create } from 'zustand'
import type { CallTarget } from './call'

/**
 * Screens of the signed-in app. A voice call is not a screen: it lives in the
 * call store and keeps going while the user moves between Portais and channels.
 */
export type View =
  | { name: 'portals' }
  | { name: 'newPortal' }
  /** `channelId`: the text or voice channel open in the Portal (null: pick one). */
  | { name: 'portal'; portalId: string; channelId: string | null }
  | { name: 'invite'; code: string }
  /**
   * Amigos, with the Sussurro with `userId` open; or, with `requests`,
   * Solicitações (friend and message requests).
   */
  | { name: 'friends'; userId: string | null; requests?: boolean }
  /** One character's sheet; `back` is the screen it was opened from. */
  | { name: 'character'; id: string; back: View }
  /** The sheet editor (B13) for a template of a mesa. */
  | { name: 'sheetEditor'; templateId: string; channelId: string; back: View }
  /** Importing a sheet from a PDF into a mesa (B14). */
  | { name: 'sheetImport'; channelId: string; back: View }
  /** Reviewing an imported sheet over its PDF (B15). */
  | { name: 'sheetReview'; templateId: string; channelId: string; back: View }

const LAST_CHANNEL_KEY = 'share-last-channel'
const LAST_PORTAL_KEY = 'share-last-portal'

function readLastChannels(): Record<string, string> {
  try {
    return (
      (JSON.parse(localStorage.getItem(LAST_CHANNEL_KEY) ?? '{}') as Record<string, string>) ?? {}
    )
  } catch {
    return {}
  }
}

interface NavState {
  view: View
  /** The channel last open in each Portal, to go back to it. */
  lastChannel: Record<string, string>
  /** The Portal last open, where the app starts. */
  lastPortal: string | null
  goPortals: () => void
  goNewPortal: () => void
  openPortal: (portalId: string, channelId?: string | null) => void
  openInvite: (code: string) => void
  openFriends: (userId?: string | null) => void
  openRequests: () => void
  /** Opens a character, coming back to the current screen. */
  openCharacter: (id: string) => void
  openSheetEditor: (templateId: string, channelId: string) => void
  openSheetImport: (channelId: string) => void
  /** Opens the review of an imported sheet; from the import, it takes its place. */
  openSheetReview: (templateId: string, channelId: string) => void
  /** Goes back from a character or the editor. */
  back: () => void
}

export const useNav = create<NavState>()((set, get) => ({
  view: { name: 'portals' },
  lastChannel: readLastChannels(),
  lastPortal: localStorage.getItem(LAST_PORTAL_KEY),
  goPortals: () => set({ view: { name: 'portals' } }),
  goNewPortal: () => set({ view: { name: 'newPortal' } }),
  openPortal: (portalId, channelId) => {
    const chosen = channelId ?? get().lastChannel[portalId] ?? null
    set((s) => {
      const lastChannel = chosen ? { ...s.lastChannel, [portalId]: chosen } : s.lastChannel
      if (chosen) localStorage.setItem(LAST_CHANNEL_KEY, JSON.stringify(lastChannel))
      localStorage.setItem(LAST_PORTAL_KEY, portalId)
      return {
        view: { name: 'portal', portalId, channelId: chosen },
        lastChannel,
        lastPortal: portalId,
      }
    })
  },
  openInvite: (code) => set({ view: { name: 'invite', code } }),
  openFriends: (userId) => set({ view: { name: 'friends', userId: userId ?? null } }),
  openRequests: () => set({ view: { name: 'friends', userId: null, requests: true } }),
  openCharacter: (id) => set((s) => ({ view: { name: 'character', id, back: s.view } })),
  openSheetEditor: (templateId, channelId) =>
    set((s) => ({ view: { name: 'sheetEditor', templateId, channelId, back: s.view } })),
  openSheetImport: (channelId) =>
    set((s) => ({ view: { name: 'sheetImport', channelId, back: s.view } })),
  openSheetReview: (templateId, channelId) =>
    set((s) => ({
      view: {
        name: 'sheetReview',
        templateId,
        channelId,
        back: s.view.name === 'sheetImport' ? s.view.back : s.view,
      },
    })),
  back: () => set((s) => ({ view: 'back' in s.view ? s.view.back : { name: 'portals' } })),
}))

/** The channel on screen, if a Portal is open. */
export function openChannelId(): string | null {
  const { view } = useNav.getState()
  return view.name === 'portal' ? view.channelId : null
}

/** Shows the screen of a call: its voice channel, or the Sussurro it came from. */
export function goToCall(target: CallTarget) {
  const nav = useNav.getState()
  if (target.kind === 'portal' && target.portalId) nav.openPortal(target.portalId, target.channelId)
  else nav.openFriends(target.peerId ?? null)
}

/** The Sussurro on screen, if Amigos is open. */
export function openWhisperUserId(): string | null {
  const { view } = useNav.getState()
  return view.name === 'friends' ? view.userId : null
}
