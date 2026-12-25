import { describe, expect, it } from 'vitest'
import { HEALTHY_POLL_MS, pollDue } from './poll'

describe('pollDue', () => {
  it('polls on every tick while the stream is down', () => {
    expect(pollDue({ healthy: false, background: false, sinceLastMs: 0 })).toBe(true)
    expect(pollDue({ healthy: false, background: true, sinceLastMs: 0 })).toBe(true)
  })

  it('polls rarely while the stream is open', () => {
    const open = { healthy: true, background: false }
    expect(pollDue({ ...open, sinceLastMs: HEALTHY_POLL_MS - 1 })).toBe(false)
    expect(pollDue({ ...open, sinceLastMs: HEALTHY_POLL_MS })).toBe(true)
  })

  it('rests in the background while the stream is open', () => {
    expect(pollDue({ healthy: true, background: true, sinceLastMs: HEALTHY_POLL_MS * 10 })).toBe(
      false,
    )
  })
})
