import type { SheetLayout } from '../sheet'
import { dnd5eSheet } from './dnd5e'

/** The ready-made sheets (systems with open rules). "Sistema próprio" starts from a blank page. */
export const BUILTIN_SHEETS = {
  dnd5e: { name: 'D&D 5e (SRD)', build: dnd5eSheet },
} as const satisfies Record<string, { name: string; build: () => SheetLayout }>

export type BuiltinSystem = keyof typeof BUILTIN_SHEETS
export const BUILTIN_SYSTEM_IDS = Object.keys(BUILTIN_SHEETS) as BuiltinSystem[]
export const isBuiltinSystem = (s: string): s is BuiltinSystem => s in BUILTIN_SHEETS

/** The name of the sheet a "Sistema próprio" mesa starts with. */
export const CUSTOM_SHEET_NAME = 'Ficha do sistema'

/** A blank page for a sheet made from scratch. */
export function blankSheet(): SheetLayout {
  return {
    size: { w: 210, h: 297 },
    pages: 1,
    fields: [
      {
        id: 'nome',
        key: 'nome',
        type: 'text',
        label: 'Nome do personagem',
        page: 0,
        x: 10,
        y: 10,
        w: 120,
        h: 12,
        editableBy: 'owner',
      },
      {
        id: 'retrato',
        key: 'retrato',
        type: 'image',
        label: 'Retrato',
        page: 0,
        x: 160,
        y: 10,
        w: 40,
        h: 40,
        editableBy: 'owner',
      },
    ],
  }
}
