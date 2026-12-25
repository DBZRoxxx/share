import { describe, expect, it, vi } from 'vitest'
import type { UserRow } from '@/db/schema'
import {
  forgetCachedSession,
  forgetCachedUser,
  readCachedSession,
  SESSION_CACHE_TTL_S,
  writeCachedSession,
  type CacheRedis,
} from './session-cache'

function fakeRedis() {
  const store = new Map<string, { value: string; ex: number }>()
  const redis: CacheRedis = {
    get: async (key) => store.get(key)?.value ?? null,
    mget: async (...keys) => keys.map((k) => store.get(k)?.value ?? null),
    set: async (key, value, { ex }) => void store.set(key, { value, ex }),
    del: async (...keys) => keys.filter((k) => store.delete(k)).length,
  }
  return { redis, store }
}

const now = new Date('2026-12-18T12:00:00Z')
const user: UserRow = {
  id: '11111111-1111-4111-8111-111111111111',
  nickname: 'Ana',
  avatarUrl: null,
  bio: '',
  status: 'online',
  statusMessage: '',
  onboarded: true,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-06-01T00:00:00Z'),
}
const session = {
  userId: user.id,
  expiresAt: new Date(now.getTime() + 30 * 86_400_000),
  lastUsedAt: new Date(now.getTime() - 3_600_000),
}

describe('session cache', () => {
  it('reads back what was written, dates included', async () => {
    const { redis } = fakeRedis()
    await writeCachedSession(redis, 'abc', session, user, now)
    const hit = await readCachedSession(redis, 'abc', now)
    expect(hit).toEqual({ session, user })
    expect(hit?.user.createdAt).toBeInstanceOf(Date)
  })

  it('misses without the user, after forgetting either key, or once expired', async () => {
    const { redis } = fakeRedis()
    await writeCachedSession(redis, 'abc', session, null, now)
    expect(await readCachedSession(redis, 'abc', now)).toBeNull()

    await writeCachedSession(redis, 'abc', session, user, now)
    await forgetCachedUser(redis, user.id)
    expect(await readCachedSession(redis, 'abc', now)).toBeNull()

    await writeCachedSession(redis, 'abc', session, user, now)
    await forgetCachedSession(redis, 'abc')
    expect(await readCachedSession(redis, 'abc', now)).toBeNull()

    await writeCachedSession(redis, 'abc', session, user, now)
    expect(await readCachedSession(redis, 'abc', session.expiresAt)).toBeNull()
  })

  it('reads a session it has seen with one command, still noticing every change', async () => {
    const { redis } = fakeRedis()
    await writeCachedSession(redis, 'seen', session, user, now)
    await readCachedSession(redis, 'seen', now)

    const get = vi.spyOn(redis, 'get')
    const mget = vi.spyOn(redis, 'mget')
    expect(await readCachedSession(redis, 'seen', now)).toEqual({ session, user })
    expect(mget).toHaveBeenCalledTimes(1)

    const renamed = { ...user, nickname: 'Bia' }
    await writeCachedSession(redis, 'seen', session, renamed, now)
    expect((await readCachedSession(redis, 'seen', now))?.user.nickname).toBe('Bia')
    expect(await readCachedSession(redis, 'seen', session.expiresAt)).toBeNull()

    await forgetCachedUser(redis, user.id)
    expect(await readCachedSession(redis, 'seen', now)).toBeNull()

    await writeCachedSession(redis, 'seen', session, user, now)
    await forgetCachedSession(redis, 'seen')
    expect(await readCachedSession(redis, 'seen', now)).toBeNull()
    expect(get).not.toHaveBeenCalled()
  })

  it('never keeps a session past its expiry', async () => {
    const { redis, store } = fakeRedis()
    await writeCachedSession(redis, 'abc', session, user, now)
    expect(store.get('sess:{abc}')?.ex).toBe(SESSION_CACHE_TTL_S)

    const soon = { ...session, expiresAt: new Date(now.getTime() + 60_000) }
    await writeCachedSession(redis, 'soon', soon, user, now)
    expect(store.get('sess:{soon}')?.ex).toBe(60)

    const gone = { ...session, expiresAt: new Date(now.getTime() - 1000) }
    await writeCachedSession(redis, 'gone', gone, user, now)
    expect(store.has('sess:{gone}')).toBe(false)
  })

  it('treats unreadable entries as a miss', async () => {
    const { redis, store } = fakeRedis()
    store.set('sess:{abc}', { value: 'not json', ex: 60 })
    expect(await readCachedSession(redis, 'abc', now)).toBeNull()
  })
})
