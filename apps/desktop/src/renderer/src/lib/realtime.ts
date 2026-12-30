import { useAuth } from '@/stores/auth'
import { WEB_URL } from './config'

/**
 * Live updates from the web app's /api/realtime (Upstash Realtime: server-sent
 * events over Redis Streams). The browser EventSource can't send the session
 * header, so this reads the stream with fetch.
 *
 * Each event carries a stream id; reconnecting with `last_ack_<channel>=<id>`
 * replays whatever was missed. The server closes the stream every few minutes
 * (asking to reconnect) and pings idle channels; a silent connection is
 * dropped and opened again.
 *
 * While a stream is open the app needs no polling: that lets the server's
 * database sleep when nobody does anything (see realtimeHealthy).
 */

export interface RealtimeMessage {
  channel: string
  event: string
  data: unknown
}

type Listener = (message: RealtimeMessage) => void

const SILENCE_TIMEOUT_MS = 75_000
const MAX_BACKOFF_MS = 30_000

/** Streams open right now, across clients. */
let openStreams = 0

/**
 * Is a realtime stream open (and not silent)? Then fallback polls can skip:
 * what they would fetch arrives live, and a dropped stream resyncs on reconnect.
 */
export function realtimeHealthy(): boolean {
  return openStreams > 0
}

export class RealtimeClient {
  private channels: string[] = []
  /**
   * Last stream id seen per channel, for replay; for a channel with none yet,
   * the server time its stream opened (never this computer's clock).
   */
  private readonly lastAck = new Map<string, string>()
  private controller: AbortController | null = null
  private running = false
  private backoff = 1000
  private generation = 0

  constructor(
    private readonly onMessage: Listener,
    /**
     * Called after reconnecting from a dropped stream: whatever polls as a
     * fallback should catch up. Not after the server's planned reconnects,
     * which replay what was missed.
     */
    private readonly onReconnect: () => void,
  ) {}

  /** Subscribes to exactly these channels (reconnects only when they change). */
  setChannels(channels: string[]) {
    const next = [...new Set(channels)].sort()
    if (next.join('\n') === this.channels.join('\n')) return
    // New channels start from now (the server says when); known ones keep their position.
    for (const c of [...this.lastAck.keys()]) if (!next.includes(c)) this.lastAck.delete(c)
    this.channels = next
    if (this.running) this.restart()
  }

  start() {
    if (this.running) return
    this.running = true
    this.restart()
  }

  stop() {
    this.running = false
    this.generation++
    this.controller?.abort()
    this.controller = null
  }

  private restart() {
    this.generation++
    this.controller?.abort()
    this.controller = null
    if (this.channels.length) void this.run(this.generation)
  }

  private async run(generation: number) {
    // A dropped stream (unlike a planned reconnect) may have lost events.
    let dropped = false
    while (this.running && generation === this.generation) {
      const token = useAuth.getState().token
      if (!WEB_URL || !token) return
      const controller = new AbortController()
      this.controller = controller
      let silence: ReturnType<typeof setTimeout> | undefined
      const alive = () => {
        clearTimeout(silence)
        silence = setTimeout(() => controller.abort(), SILENCE_TIMEOUT_MS)
      }
      try {
        const params = new URLSearchParams()
        for (const c of this.channels) params.append('channel', c)
        for (const c of this.channels) {
          const ack = this.lastAck.get(c)
          if (ack) params.set(`last_ack_${c}`, ack)
        }
        alive()
        const res = await fetch(`${WEB_URL}/api/realtime?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        })
        if (res.status === 401) {
          useAuth.getState().expire()
          return
        }
        if (!res.ok || !res.body) throw new Error(`realtime ${res.status}`)
        const from = res.headers.get('X-Realtime-From')
        if (from) for (const c of this.channels) if (!this.lastAck.has(c)) this.lastAck.set(c, from)
        if (dropped) this.onReconnect()
        this.backoff = 1000
        openStreams++
        try {
          dropped = (await this.read(res.body, controller, alive)) !== 'reconnect'
        } finally {
          openStreams--
        }
      } catch (error) {
        if (!controller.signal.aborted) console.warn('[realtime] connection failed', error)
        dropped = true
        if (!this.running || generation !== this.generation) return
        await new Promise((resolve) => setTimeout(resolve, this.backoff))
        this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF_MS)
      } finally {
        clearTimeout(silence)
      }
    }
  }

  private async read(
    body: ReadableStream<Uint8Array>,
    controller: AbortController,
    alive: () => void,
  ): Promise<'reconnect' | 'closed'> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return 'closed'
      alive()
      buffer += decoder.decode(value, { stream: true })
      let end: number
      while ((end = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = frame
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (!data) continue
        let message: Record<string, unknown>
        try {
          message = JSON.parse(data) as Record<string, unknown>
        } catch {
          continue
        }
        if (message.type === 'reconnect') {
          controller.abort()
          return 'reconnect'
        }
        if (typeof message.id === 'string' && typeof message.channel === 'string') {
          this.lastAck.set(message.channel, message.id)
          try {
            this.onMessage({
              channel: message.channel,
              event: String(message.event),
              data: message.data,
            })
          } catch (error) {
            console.error('[realtime] handler failed', error)
          }
        }
      }
    }
  }
}
