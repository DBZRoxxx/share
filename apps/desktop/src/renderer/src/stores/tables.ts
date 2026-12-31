import type { TableDetail, TableNote } from '@share/shared/table'
import { create } from 'zustand'
import { createTickets } from '@/lib/latest'
import { tableApi } from '@/lib/table-api'
import { useAvatars } from './avatars'

/**
 * Mesas the user opened: their details and the notes passed at them. Updated by the Portal's realtime events (portal/live.ts).
 */
interface TablesState {
  details: Record<string, TableDetail>
  /** Notes by mesa, newest last. */
  notes: Record<string, TableNote[]>
  /** Notes the user closed (by id). */
  dismissed: Record<string, true>
  load: (channelId: string) => Promise<TableDetail | null>
  set: (detail: TableDetail) => void
  loadNotes: (channelId: string) => Promise<void>
  addNote: (note: TableNote) => void
  dismiss: (id: string) => void
  reset: () => void
}

const ticket = createTickets()

const initial = { details: {}, notes: {}, dismissed: {} }

export const useTables = create<TablesState>()((set, get) => ({
  ...initial,

  load: async (channelId) => {
    const fresh = ticket(channelId)
    try {
      const detail = await tableApi.get(channelId)
      if (!fresh()) return get().details[channelId] ?? null
      get().set(detail)
      return detail
    } catch (error) {
      console.warn('[tables] load failed', error)
      return null
    }
  },

  set: (detail) => {
    const { set: setAvatar } = useAvatars.getState()
    for (const m of detail.members) setAvatar(m.userId, m.avatarUrl)
    set((s) => ({ details: { ...s.details, [detail.channelId]: detail } }))
  },

  loadNotes: async (channelId) => {
    try {
      const { notes } = await tableApi.notes(channelId)
      set((s) => ({ notes: { ...s.notes, [channelId]: notes.slice().reverse() } }))
    } catch (error) {
      console.warn('[tables] notes failed', error)
    }
  },

  addNote: (note) =>
    set((s) => {
      const list = s.notes[note.channelId] ?? []
      if (list.some((n) => n.id === note.id)) return s
      return { notes: { ...s.notes, [note.channelId]: [...list, note].slice(-50) } }
    }),

  dismiss: (id) => set((s) => ({ dismissed: { ...s.dismissed, [id]: true } })),

  reset: () => set(initial),
}))
