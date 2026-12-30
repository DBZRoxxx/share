import { describe, expect, it } from 'vitest'
import { withServerStart } from './realtime-start'

const NOW = 1_800_000_000_000
const ack = (query: string, channel: string) =>
  withServerStart(`https://x.test/api/realtime?${query}`, NOW).searchParams.get(
    `last_ack_${channel}`,
  )

describe('withServerStart', () => {
  it('starts a channel without a position now', () => {
    expect(ack('channel=a', 'a')).toBe(String(NOW))
  })

  it('keeps the position of an event already seen', () => {
    expect(ack(`channel=a&last_ack_a=${NOW - 5000}-3`, 'a')).toBe(`${NOW - 5000}-3`)
  })

  it('does not wait for the future when the computer clock is ahead', () => {
    expect(ack(`channel=a&last_ack_a=${NOW + 120_000}`, 'a')).toBe(String(NOW))
  })

  it('treats each channel on its own', () => {
    const query = `channel=a&channel=b&last_ack_b=${NOW - 1}-0`
    expect(ack(query, 'a')).toBe(String(NOW))
    expect(ack(query, 'b')).toBe(`${NOW - 1}-0`)
  })
})
