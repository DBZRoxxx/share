import type { TableItem } from '@share/shared/items'
import { create } from 'zustand'
import { createTickets } from '@/lib/latest'
import { itemApi } from '@/lib/item-api'

/** The Mestre's items, by mesa. Loaded when a window that shows them opens. */
interface ItemsState {
  byTable: Record<string, TableItem[]>
  load: (channelId: string) => Promise<void>
  put: (channelId: string, item: TableItem) => void
  drop: (channelId: string, id: string) => void
  reset: () => void
}

const ticket = createTickets()
const byName = (a: TableItem, b: TableItem) => a.name.localeCompare(b.name, 'pt-BR')

export const useItems = create<ItemsState>()((set) => {
  const change = (channelId: string, fn: (items: TableItem[]) => TableItem[]) =>
    set((s) => ({
      byTable: { ...s.byTable, [channelId]: fn(s.byTable[channelId] ?? []).sort(byName) },
    }))
  return {
    byTable: {},
    load: async (channelId) => {
      const fresh = ticket(channelId)
      const { items } = await itemApi.list(channelId)
      if (fresh()) change(channelId, () => [...items])
    },
    put: (channelId, item) =>
      change(channelId, (items) => [...items.filter((i) => i.id !== item.id), item]),
    drop: (channelId, id) => change(channelId, (items) => items.filter((i) => i.id !== id)),
    reset: () => set({ byTable: {} }),
  }
})
