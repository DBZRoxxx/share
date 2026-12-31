import { describe, expect, it } from 'vitest'
import {
  canAdminTable,
  canIsolate,
  formatIsolated,
  parseIsolated,
  sameVoiceGroup,
  canPublish,
  canRoll,
  canRollSecret,
  canRunTable,
  canSeatPlayers,
  canSendNote,
  rollRequestSchema,
  tableCreateSchema,
  tableMemberUpdateSchema,
  tableNameSchema,
  tableSeatOrderSchema,
  type TableSeat,
  normalizeSystems,
  tableMeSchema,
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

  it('reads systems Tavernly no longer offers as the group own system', () => {
    expect(normalizeSystems(['dnd5e'])).toEqual(['dnd5e'])
    expect(normalizeSystems(['ordem-paranormal', 'dnd5e', 'coc7'])).toEqual(['custom', 'dnd5e'])
    expect(normalizeSystems([])).toEqual(['custom'])
  })

  it('only accepts real dice expressions', () => {
    expect(rollRequestSchema.parse({ expr: '1d20+5' })).toEqual({ expr: '1d20+5', secret: false })
    expect(rollRequestSchema.safeParse({ expr: 'drop table' }).success).toBe(false)
  })

  it('orders Jogadores by dragging, no longer by a seat number', () => {
    const a = '5b0c7f0e-1d2a-4c3b-9e8f-0a1b2c3d4e5f'
    const b = '6c1d8a1f-2e3b-4d4c-8f9a-1b2c3d4e5f60'
    expect(tableSeatOrderSchema.safeParse({ order: [b, a] }).success).toBe(true)
    expect(tableSeatOrderSchema.safeParse({ order: [a, a] }).success).toBe(false)
    expect(tableSeatOrderSchema.safeParse({ order: [] }).success).toBe(false)
    expect(tableMemberUpdateSchema.safeParse({ seat: 2 }).success).toBe(false)
    expect(canSeatPlayers(mestre)).toBe(true)
    expect(canSeatPlayers(coMestre)).toBe(true)
    expect(canSeatPlayers(jogador)).toBe(false)
  })
})

describe('isolation', () => {
  it('lets only the Mestre mute Jogadores', () => {
    expect(canIsolate(mestre)).toBe(true)
    expect(canIsolate(coMestre)).toBe(true)
    expect(canIsolate(seat('a', 'jogador', true))).toBe(false)
    expect(canIsolate(jogador)).toBe(false)
    expect(canIsolate(null)).toBe(false)
  })

  it('reads and writes the muted list, dropping anything malformed', () => {
    expect(parseIsolated(undefined)).toEqual([])
    expect(parseIsolated('')).toEqual([])
    expect(parseIsolated('a,b,,a,c d,e')).toEqual(['a', 'b', 'e'])
    expect(formatIsolated(['j2', 'j', 'j'])).toBe('j,j2')
    expect(formatIsolated([])).toBe('')
    expect(parseIsolated(formatIsolated(['x', 'y']))).toEqual(['x', 'y'])
  })

  it('splits the mesa in two groups that only hear themselves', () => {
    const muted = new Set(['j', 'j2'])
    expect(sameVoiceGroup('j', 'j2', muted)).toBe(true)
    expect(sameVoiceGroup('m', 'j3', muted)).toBe(true)
    expect(sameVoiceGroup('m', 'j', muted)).toBe(false)
    expect(sameVoiceGroup('j', 'j3', muted)).toBe(false)
    expect(sameVoiceGroup('m', 'j', new Set())).toBe(true)
  })
})

describe('tableMeSchema', () => {
  const ok = (v: unknown) => tableMeSchema.safeParse(v).success
  it('takes a color, a character, or none of them', () => {
    expect(ok({ diceColor: '#12ab9f' })).toBe(true)
    expect(ok({ diceColor: null })).toBe(true)
    expect(ok({ characterId: '00000000-0000-4000-8000-000000000001' })).toBe(true)
    expect(ok({ characterId: null })).toBe(true)
  })
  it('refuses anything else', () => {
    for (const v of [{}, { diceColor: 'red' }, { diceColor: '#12AB9F' }, { characterId: 'x' }]) {
      expect(ok(v)).toBe(false)
    }
  })
})
