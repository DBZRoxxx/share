import { describe, expect, it } from 'vitest'
import {
  canAdminTable,
  canPublish,
  canRoll,
  canRollSecret,
  canRunTable,
  canSendNote,
  rollRequestSchema,
  tableCreateSchema,
  tableNameSchema,
  type TableSeat,
  normalizeSystems,
} from './table'

const seat = (userId: string, tag: TableSeat['tag'], admin = false): TableSeat => ({
  userId,
  tag,
  admin,
})
const mestre = seat('m', 'mestre', true)
const coMestre = seat('m2', 'mestre')
const jogador = seat('j', 'jogador')
const jogador2 = seat('j2', 'jogador')
const espectador = seat('e', 'espectador')

describe('mesa permissions', () => {
  it('lets the Mestre run the mesa and roll in secret', () => {
    expect(canRunTable(mestre)).toBe(true)
    expect(canRunTable(jogador)).toBe(false)
    expect(canRunTable(seat('a', 'jogador', true))).toBe(true)
    expect(canRollSecret(coMestre)).toBe(true)
    expect(canRollSecret(seat('a', 'jogador', true))).toBe(false)
    expect(canAdminTable(mestre)).toBe(true)
    expect(canAdminTable(coMestre)).toBe(false)
  })

  it('keeps spectators watching', () => {
    expect(canPublish(espectador)).toBe(false)
    expect(canRoll(espectador)).toBe(false)
    expect(canPublish(jogador)).toBe(true)
    expect(canPublish(null)).toBe(false)
  })

  it('routes notes: Mestre to anyone, Jogador to Mestres only', () => {
    expect(canSendNote(mestre, [jogador, jogador2])).toBe(true)
    expect(canSendNote(mestre, [espectador])).toBe(true)
    expect(canSendNote(jogador, [mestre])).toBe(true)
    expect(canSendNote(jogador, [mestre, coMestre])).toBe(true)
    expect(canSendNote(jogador, [jogador2])).toBe(false)
    expect(canSendNote(espectador, [mestre])).toBe(false)
    expect(canSendNote(mestre, [mestre])).toBe(false)
    expect(canSendNote(mestre, [])).toBe(false)
  })
})

describe('mesa schemas', () => {
  it('validates names and systems', () => {
    expect(tableNameSchema.parse(" Crônicas de Vel'Anor ")).toBe("Crônicas de Vel'Anor")
    expect(tableNameSchema.safeParse('a  b').success).toBe(false)
    expect(tableCreateSchema.safeParse({ name: 'X', systems: [] }).success).toBe(false)
    expect(tableCreateSchema.safeParse({ name: 'X', systems: ['dnd5e', 'dnd5e'] }).success).toBe(
      false,
    )
    expect(tableCreateSchema.safeParse({ name: 'X', systems: ['gurps'] }).success).toBe(false)
    expect(tableCreateSchema.safeParse({ name: 'X', systems: ['coc7'] }).success).toBe(false)
    expect(tableCreateSchema.parse({ name: 'X', systems: ['custom', 'dnd5e'] }).systems[0]).toBe(
      'custom',
    )
  })

  it('reads systems Share no longer offers as the group own system', () => {
    expect(normalizeSystems(['dnd5e'])).toEqual(['dnd5e'])
    expect(normalizeSystems(['ordem-paranormal', 'dnd5e', 'coc7'])).toEqual(['custom', 'dnd5e'])
    expect(normalizeSystems([])).toEqual(['custom'])
  })

  it('only accepts real dice expressions', () => {
    expect(rollRequestSchema.parse({ expr: '1d20+5' })).toEqual({ expr: '1d20+5', secret: false })
    expect(rollRequestSchema.safeParse({ expr: 'drop table' }).success).toBe(false)
  })
})
