import { afterEach, describe, expect, it, vi } from 'vitest'
import { observeServerTime, resetServerClock, serverNow } from './server-clock'

describe('server clock', () => {
  afterEach(() => {
    resetServerClock()
    vi.useRealTimers()
  })

  it('is the local clock until the server tells its time', () => {
    vi.useFakeTimers({ now: 10_000 })
    expect(serverNow()).toBe(10_000)
  })

  it('follows the server when the local clock is behind', () => {
    vi.useFakeTimers({ now: 10_000 })
    // Sent at 9_800, answered at 10_000: the server read 70_000 halfway.
    observeServerTime(70_000, 9_800, 10_000)
    expect(serverNow()).toBe(10_000 + 70_000 - 9_900)
  })

  it('ignores slow answers and answers without a time', () => {
    vi.useFakeTimers({ now: 10_000 })
    observeServerTime(70_000, 0, 10_000)
    observeServerTime(undefined, 9_900, 10_000)
    expect(serverNow()).toBe(10_000)
  })
})
