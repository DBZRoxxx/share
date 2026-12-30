import { formatIsolated, parseIsolated } from '@share/shared/table'
import { create } from 'zustand'

const NONE: ReadonlySet<string> = new Set()

/**
 * The Mestre muting Jogadores at the mesa: the muted ones hear only one
 * another, everyone else hears only those not muted (see `useTableIsolation`).
 */
interface IsolationState {
  /** The Mestre's own list, by mesa: put on their participant while in the call. */
  mine: Record<string, string>
  /** Who is muted in the current mesa call, as the Mestre's participant says. */
  active: { channelId: string; ids: ReadonlySet<string>; key: string } | null
  toggle: (channelId: string, userId: string) => void
  clearMine: (channelId: string) => void
  setActive: (channelId: string | null, value: string) => void
}

export const useIsolation = create<IsolationState>()((set, get) => ({
  mine: {},
  active: null,
  toggle: (channelId, userId) =>
    set((s) => {
      const ids = new Set(parseIsolated(s.mine[channelId]))
      if (ids.has(userId)) ids.delete(userId)
      else ids.add(userId)
      return { mine: { ...s.mine, [channelId]: formatIsolated(ids) } }
    }),
  clearMine: (channelId) =>
    set((s) => {
      if (!s.mine[channelId]) return s
      const { [channelId]: _, ...rest } = s.mine
      return { mine: rest }
    }),
  setActive: (channelId, value) => {
    const key = channelId ? formatIsolated(parseIsolated(value)) : ''
    const cur = get().active
    if (!channelId || !key) {
      if (cur) set({ active: null })
      return
    }
    if (cur?.channelId === channelId && cur.key === key) return
    set({ active: { channelId, ids: new Set(parseIsolated(key)), key } })
  },
}))

/** Who is muted in the current mesa call (empty outside one). */
export const useIsolatedIds = (): ReadonlySet<string> => useIsolation((s) => s.active?.ids ?? NONE)

/** Whom the Mestre chose to mute at a mesa (in effect once their participant says so). */
export const useMutedByMe = (channelId: string) => useIsolation((s) => s.mine[channelId] ?? '')
