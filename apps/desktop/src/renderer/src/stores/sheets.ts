import type { CharacterResponse, CharacterSummary, TableSheet } from '@share/shared/sheet'
import { create } from 'zustand'
import { sheetApi } from '@/lib/sheet-api'

/**
 * Fichas the user can see: the sheets of each mesa opened, the characters at
 * each mesa (theirs, or all of them for the Mestre), their own characters
 * everywhere, and full characters opened. Kept fresh by `character` and
 * `sheets` realtime events (portal/live.ts).
 */
interface SheetsState {
  tableSheets: Record<string, TableSheet[]>
  tableCharacters: Record<string, CharacterSummary[]>
  /** Every character of the user (Personagens tab); null until loaded. */
  mine: CharacterSummary[] | null
  characters: Record<string, CharacterResponse>
  /** The character open in the drawer during a session, by mesa. */
  drawer: Record<string, string | null>
  loadTableSheets: (channelId: string) => Promise<void>
  setTableSheets: (channelId: string, sheets: TableSheet[]) => void
  loadTableCharacters: (channelId: string) => Promise<void>
  loadMine: () => Promise<void>
  loadCharacter: (id: string) => Promise<CharacterResponse | null>
  setCharacter: (response: CharacterResponse) => void
  dropCharacter: (id: string) => void
  openDrawer: (channelId: string, characterId: string | null) => void
  /** A `sheets` event: a mesa's sheets changed (maybe a new version for its characters). */
  onSheetsEvent: (channelId: string) => void
  /** A `character` event: refetch what is loaded. */
  onCharacterEvent: (id: string, channelId: string, deleted: boolean) => void
  reset: () => void
}

const initial = { tableSheets: {}, tableCharacters: {}, mine: null, characters: {}, drawer: {} }

export const useSheets = create<SheetsState>()((set, get) => ({
  ...initial,

  loadTableSheets: async (channelId) => {
    try {
      const { sheets } = await sheetApi.tableSheets(channelId)
      get().setTableSheets(channelId, sheets)
    } catch (error) {
      console.warn('[sheets] table sheets failed', error)
    }
  },
  setTableSheets: (channelId, sheets) =>
    set((s) => ({ tableSheets: { ...s.tableSheets, [channelId]: sheets } })),

  loadTableCharacters: async (channelId) => {
    try {
      const { characters } = await sheetApi.tableCharacters(channelId)
      set((s) => ({ tableCharacters: { ...s.tableCharacters, [channelId]: characters } }))
    } catch (error) {
      console.warn('[sheets] table characters failed', error)
    }
  },

  loadMine: async () => {
    try {
      const { characters } = await sheetApi.myCharacters()
      set({ mine: characters })
    } catch (error) {
      console.warn('[sheets] my characters failed', error)
    }
  },

  loadCharacter: async (id) => {
    try {
      const response = await sheetApi.character(id)
      get().setCharacter(response)
      return response
    } catch (error) {
      console.warn('[sheets] character failed', error)
      return null
    }
  },
  setCharacter: (response) =>
    set((s) => ({ characters: { ...s.characters, [response.character.id]: response } })),
  dropCharacter: (id) =>
    set((s) => {
      const { [id]: _gone, ...characters } = s.characters
      return {
        characters,
        mine: s.mine?.filter((c) => c.id !== id) ?? null,
        tableCharacters: Object.fromEntries(
          Object.entries(s.tableCharacters).map(([k, list]) => [
            k,
            list.filter((c) => c.id !== id),
          ]),
        ),
      }
    }),

  openDrawer: (channelId, characterId) =>
    set((s) => ({ drawer: { ...s.drawer, [channelId]: characterId } })),

  onSheetsEvent: (channelId) => {
    const s = get()
    if (s.tableSheets[channelId]) void s.loadTableSheets(channelId)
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
    if (s.mine) void s.loadMine()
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
