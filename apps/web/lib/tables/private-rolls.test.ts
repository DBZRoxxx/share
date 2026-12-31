import type { TableSeat, TableTag } from '@share/shared/table'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@/db'
import type { StoredEnvelope } from '@/lib/portals/channel-db'

const getChannelMeta = vi.hoisted(() => vi.fn(async () => new Map<string, string>()))
vi.mock('@/lib/portals/channel-db', () => ({ getChannelMeta }))
vi.mock('@/lib/chat-plan', () => import('../chat-plan'))

import { fillPrivateRolls, privateRollMeta, rollMode } from './private-rolls'

const seat = (tag: TableTag): TableSeat => ({ userId: 'u', tag, admin: false })
const result = { terms: [], modifier: 9, total: 9 }

describe('rollMode', () => {
  it('is public unless asked', () => {
    expect(rollMode({ secret: false }, seat('jogador'))).toBe('public')
  })
  it('lets anyone who rolls do it in private', () => {
    expect(rollMode({ mode: 'self', secret: false }, seat('jogador'))).toBe('self')
    expect(rollMode({ mode: 'gm', secret: false }, seat('jogador'))).toBe('gm')
  })
  it('makes a roll of the Mestre for the Mestre their own', () => {
    expect(rollMode({ mode: 'gm', secret: false }, seat('mestre'))).toBe('self')
  })
  it('takes the hidden rolls of older apps from the Mestre only', () => {
    expect(rollMode({ secret: true }, seat('mestre'))).toBe('self')
    expect(rollMode({ secret: true }, seat('jogador'))).toBeNull()
  })
})

describe('fillPrivateRolls', () => {
  const roll = (id: string, to?: 'self' | 'gm'): StoredEnvelope => ({
    seq: 1,
    from: 'ana',
    fromName: 'Ana',
    event: { v: 1, id, ts: 1, kind: 'roll', expr: '1d20', result: null, ...(to && { to }) },
  })
  const text: StoredEnvelope = {
    seq: 2,
    from: 'ana',
    fromName: 'Ana',
    event: { v: 1, id: 't', ts: 1, kind: 'text', text: 'oi' },
  }
  const db = {} as Db
  const seenBy = async (user: string) => {
    const events = await fillPrivateRolls(db, 'c', user, [roll('a', 'self'), roll('b', 'gm'), text])
    return events.flatMap((e) => (e.event.kind === 'roll' && e.event.result ? [e.event.id] : []))
  }
  beforeEach(() => {
    getChannelMeta.mockReset()
    getChannelMeta.mockResolvedValue(
      new Map([
        privateRollMeta('a', { to: ['ana'], result }),
        privateRollMeta('b', { to: ['ana', 'leo'], result }),
      ]),
    )
  })

  it('gives each result only to those it is for', async () => {
    expect(await seenBy('ana')).toEqual(['a', 'b'])
    expect(await seenBy('leo')).toEqual(['b'])
    expect(await seenBy('bia')).toEqual([])
  })
  it('asks for nothing without private rolls', async () => {
    const events = [text, roll('old')]
    expect(await fillPrivateRolls(db, 'c', 'ana', events)).toBe(events)
    expect(getChannelMeta).not.toHaveBeenCalled()
  })
})
