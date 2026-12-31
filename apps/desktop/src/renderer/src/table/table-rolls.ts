import {
  TABLE_SYSTEMS,
  type RollMode,
  type RollResponse,
  type TableDetail,
} from '@share/shared/table'
import { evaluateSheet, rollExpression, type SheetLayout } from '@share/shared/sheet'
import type { CharacterData } from '@share/shared/sheet'
import { useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { tableApi } from '@/lib/table-api'
import { loadedChannel } from '@/portal/channel-chat'
import type { RollSuggestion } from '@/room/chat-context'
import { useSheets, useTableCharacters } from '@/stores/sheets'

/**
 * Rolls at a mesa: the result lands in its chat, for whoever `mode` says. Null
 * when it did not work (the user is told).
 */
export async function rollAtTable(
  channelId: string,
  expr: string,
  label?: string | null,
  mode: RollMode = 'public',
): Promise<RollResponse | null> {
  try {
    const res = await tableApi.roll(channelId, { expr, label: label?.trim() || undefined, mode })
    // Everyone gets a private roll without its result; the roller has it here.
    if (res.envelope) loadedChannel(channelId)?.receive([res.envelope])
    return res
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu para rolar.')
    return null
  }
}

/** Common dice besides the system's quick rolls. */
const COMMON: RollSuggestion[] = [
  { label: '2d6', expr: '2d6' },
  { label: 'd100', expr: '1d100' },
]

/**
 * What `/r` offers at a mesa: the rolls of the viewer's characters there
 * (their sheets' skills and attacks, with today's numbers), then the main
 * system's quick rolls and common dice.
 */
export function useRollSuggestions(table: TableDetail | null, me: string): RollSuggestion[] {
  const channelId = table?.channelId ?? ''
  const characters = useTableCharacters(channelId)
  const loaded = useSheets((s) => s.characters)
  const mine = useMemo(() => characters.filter((c) => c.ownerId === me), [characters, me])

  useEffect(() => {
    if (channelId) void useSheets.getState().loadTableCharacters(channelId)
  }, [channelId])
  useEffect(() => {
    for (const c of mine) {
      if (!useSheets.getState().characters[c.id]) void useSheets.getState().loadCharacter(c.id)
    }
  }, [mine])

  return useMemo(() => {
    const out: RollSuggestion[] = []
    for (const c of mine) {
      const response = loaded[c.id]
      if (!response) continue
      const layout = response.template.layout as SheetLayout
      let numbers = {}
      try {
        numbers = evaluateSheet(layout, response.character.data as CharacterData)
      } catch {
        continue
      }
      for (const f of layout.fields) {
        const template = 'roll' in f && typeof f.roll === 'string' ? f.roll : ''
        if (!template) continue
        const expr = rollExpression(template, numbers)
        const name = f.label || f.key
        if (expr) out.push({ label: name.slice(0, 80), expr, hint: c.name })
      }
    }
    const system = TABLE_SYSTEMS[table?.systems[0] ?? 'dnd5e']
    const seen = new Set(out.map((s) => s.expr + s.label))
    for (const q of [...system.quick, ...COMMON]) {
      if (seen.has(q.expr + q.label)) continue
      seen.add(q.expr + q.label)
      out.push({ label: q.label, expr: q.expr })
    }
    return out
  }, [mine, loaded, table?.systems])
}
