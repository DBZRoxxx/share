import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/stores/auth', () => ({
  useAuth: { getState: () => ({ token: 't', expire: () => {} }) },
}))
vi.mock('./config', () => ({ WEB_URL: 'http://web' }))

import { RealtimeClient } from './realtime'

/** Each request opens a stream the test writes to. */
interface Opened {
  params: URLSearchParams
  send: (message: object) => void
  drop: () => void
}
let opened: Opened[]

beforeEach(() => {
  opened = []
  vi.stubGlobal('fetch', async (url: string) => {
    let out!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start: (c) => void (out = c) })
    opened.push({
      params: new URL(url).searchParams,
      send: (m) => out.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(m)}\n\n`)),
      drop: () => out.close(),
    })
    return new Response(body, { headers: { 'X-Realtime-From': `${opened.length}000-0` } })
  })
})
afterEach(() => vi.unstubAllGlobals())

const opens = (n: number) => vi.waitFor(() => expect(opened).toHaveLength(n), { interval: 5 })

describe('RealtimeClient', () => {
  it("never sends this computer's time: a new channel has no position", async () => {
    const client = new RealtimeClient(vi.fn(), vi.fn())
    client.setChannels(['a'])
    client.start()
    await opens(1)
    expect(opened[0]!.params.get('channel')).toBe('a')
    expect(opened[0]!.params.has('last_ack_a')).toBe(false)
    client.stop()
  })

  it('continues from the server time, or from the last event', async () => {
    const got = vi.fn()
    const client = new RealtimeClient(got, vi.fn())
    client.setChannels(['a', 'b'])
    client.start()
    await opens(1)
    opened[0]!.send({ id: '1500-0', channel: 'a', event: 'e', data: 1 })
    await vi.waitFor(() => expect(got).toHaveBeenCalledOnce())
    opened[0]!.send({ type: 'reconnect' })
    await opens(2)
    expect(opened[1]!.params.get('last_ack_a')).toBe('1500-0')
    expect(opened[1]!.params.get('last_ack_b')).toBe('1000-0')
    // A channel added later starts on its own; the others keep their place.
    client.setChannels(['a', 'b', 'c'])
    await opens(3)
    expect(opened[2]!.params.get('last_ack_a')).toBe('1500-0')
    expect(opened[2]!.params.has('last_ack_c')).toBe(false)
    client.stop()
  })

  it('catches up after a drop, not after a planned reconnect', async () => {
    const back = vi.fn()
    const client = new RealtimeClient(vi.fn(), back)
    client.setChannels(['a'])
    client.start()
    await opens(1)
    opened[0]!.send({ type: 'reconnect' })
    await opens(2)
    expect(back).not.toHaveBeenCalled()
    opened[1]!.drop()
    await opens(3)
    await vi.waitFor(() => expect(back).toHaveBeenCalledOnce())
    client.stop()
  })
})
