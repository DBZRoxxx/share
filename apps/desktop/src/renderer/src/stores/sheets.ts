import type { CharacterResponse, CharacterSummary, TableSheet } from '@share/shared/sheet'
import { create } from 'zustand'
import { createTickets } from '@/lib/latest'
import { sheetApi } from '@/lib/sheet-api'

/**
 * Fichas the user can see: the sheets of each mesa opened, the characters at
 * each mesa (theirs, or all of them for the Mestre), and full characters
 * opened. Characters only show inside their mesa. Kept fresh by `character` and
 * `sheets` realtime events (portal/live.ts).
 */
interface SheetsState {
  tableSheets: Record<string, TableSheet[]>
  tableCharacters: Record<string, CharacterSummary[]>
  characters: Record<string, CharacterResponse>
  loadTableSheets: (channelId: string) => Promise<void>
  setTableSheets: (channelId: string, sheets: TableSheet[]) => void
  loadTableCharacters: (channelId: string) => Promise<void>
  loadCharacter: (id: string) => Promise<CharacterResponse | null>
  setCharacter: (response: CharacterResponse) => void
  dropCharacter: (id: string) => void
  /** A `sheets` event: a mesa's sheets changed (maybe a new version for its characters). */
  onSheetsEvent: (channelId: string) => void
  /** A `character` event: refetch what is loaded. */
  onCharacterEvent: (id: string, channelId: string, deleted: boolean) => void
  reset: () => void
}

const ticket = createTickets()

const initial = { tableSheets: {}, tableCharacters: {}, characters: {} }

export const useSheets = create<SheetsState>()((set, get) => ({
  ...initial,

  loadTableSheets: async (channelId) => {
    const fresh = ticket(`sheets:${channelId}`)
    try {
      const { sheets } = await sheetApi.tableSheets(channelId)
      if (!fresh()) return
      get().setTableSheets(channelId, sheets)
    } catch (error) {
      console.warn('[sheets] table sheets failed', error)
    }
  },
  setTableSheets: (channelId, sheets) =>
    set((s) => ({ tableSheets: { ...s.tableSheets, [channelId]: sheets } })),

  loadTableCharacters: async (channelId) => {
    const fresh = ticket(`characters:${channelId}`)
    try {
      const { characters } = await sheetApi.tableCharacters(channelId)
      if (!fresh()) return
      set((s) => ({ tableCharacters: { ...s.tableCharacters, [channelId]: characters } }))
    } catch (error) {
      console.warn('[sheets] table characters failed', error)
    }
  },

  loadCharacter: async (id) => {
    const fresh = ticket(`character:${id}`)
    try {
      const response = await sheetApi.character(id)
      if (!fresh()) return get().characters[id] ?? response
      get().setCharacter(response)
      return response
    } catch (error) {
      console.warn('[sheets] character failed', error)
      return null
    }
  },
  setCharacter: (response) =>
    set((s) => {
      const { id, updatedAt } = response.character
      // The answer to an older change than the one shown (saves overlap).
      const known = s.characters[id]
      if (known && known.character.updatedAt > updatedAt) return s
      // Lists show the change at once, without waiting for the event about it.
      const { channelId, data: _data, ...changed } = response.character
      const list = s.tableCharacters[channelId]
      return {
        characters: { ...s.characters, [id]: response },
        ...(list && {
          tableCharacters: {
            ...s.tableCharacters,
            [channelId]: list.map((c) => (c.id === id ? { ...c, ...changed } : c)),
          },
        }),
      }
    }),
  dropCharacter: (id) =>
    set((s) => {
      const { [id]: _gone, ...characters } = s.characters
      return {
        characters,
        tableCharacters: Object.fromEntries(
          Object.entries(s.tableCharacters).map(([k, list]) => [
            k,
            list.filter((c) => c.id !== id),
          ]),
        ),
      }
    }),

  onSheetsEvent: (channelId) => {
    const s = get()
    if (s.tableSheets[channelId]) void s.loadTableSheets(channelId)
    // Portraits show the bar and version of the published sheet.
    if (s.tableCharacters[channelId]) void s.loadTableCharacters(channelId)
    for (const r of Object.values(s.characters)) {
      if (r.character.channelId === channelId) void s.loadCharacter(r.character.id)
    }
  },

  onCharacterEvent: (id, channelId, deleted) => {
    const s = get()
    if (deleted) {
      s.dropCharacter(id)
      return
    }
    if (s.characters[id]) void s.loadCharacter(id)
    if (s.tableCharacters[channelId]) void s.loadTableCharacters(channelId)
  },

  reset: () => set(initial),
}))

/** The user's characters at one mesa, newest first (stable empty array). */
const NONE: CharacterSummary[] = []
export const useTableCharacters = (channelId: string) =>
  useSheets((s) => s.tableCharacters[channelId] ?? NONE)
const NO_SHEETS: TableSheet[] = []
export const useTableSheets = (channelId: string) =>
  useSheets((s) => s.tableSheets[channelId] ?? NO_SHEETS)
