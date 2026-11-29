import type { SheetLayout } from '../sheet'
import type { TableSystem } from '../table'
import { coc7Sheet } from './coc7'
import { dnd5eSheet } from './dnd5e'
import { ordemParanormalSheet } from './ordem-paranormal'
import { pf2eSheet } from './pf2e'
import { tormenta20Sheet } from './tormenta20'

/** The ready-made sheet of each default system. */
export const BUILTIN_SHEETS: Record<TableSystem, { name: string; build: () => SheetLayout }> = {
  'ordem-paranormal': { name: 'Ordem Paranormal', build: ordemParanormalSheet },
  dnd5e: { name: 'D&D 5e (SRD)', build: dnd5eSheet },
  tormenta20: { name: 'Tormenta20', build: tormenta20Sheet },
  coc7: { name: 'Call of Cthulhu 7e', build: coc7Sheet },
  pf2e: { name: 'Pathfinder 2e', build: pf2eSheet },
}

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
