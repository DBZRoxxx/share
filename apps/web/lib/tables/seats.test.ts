import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@/db'

const publishPortal = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@/db/schema', () => ({ tableMembers: {} }))
vi.mock('@/lib/realtime', () => ({ publishPortal }))

import { takePlace } from './seats'

/** A database where adding the person returns these rows (none: already there). */
const dbAdding = (rows: { userId: string }[]) =>
  ({
    insert: () => ({
      values: () => ({ onConflictDoNothing: () => ({ returning: async () => rows }) }),
    }),
  }) as unknown as Db

describe('takePlace', () => {
  beforeEach(() => publishPortal.mockClear())

  it('tells the Portal when someone comes to the mesa for the first time', async () => {
    await takePlace(dbAdding([{ userId: 'u' }]), 'p', 'c', 'u')
    expect(publishPortal).toHaveBeenCalledExactlyOnceWith('p', { type: 'table', channelId: 'c' })
  })

  it('says nothing when they already had a place', async () => {
    await takePlace(dbAdding([]), 'p', 'c', 'u')
    expect(publishPortal).not.toHaveBeenCalled()
  })
})
