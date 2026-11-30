import { LocalVideoTrack, RemoteVideoTrack, type VideoTrack } from 'livekit-client'
import { useEffect, useState } from 'react'

export interface VideoStats {
  /** What is shown: the received video, or for your own, what the camera captures. */
  width: number
  height: number
  fps: number
  /** Bits per second (your own: sent, all layers together). */
  bitrate: number
  codec: string | null
  /** Your own video: the best layer going out, when it is smaller or slower than the capture. */
  sent?: { width: number; height: number; fps: number } | null
  /** Your own video: nobody is watching, so nothing goes out. */
  idle?: boolean
  /** Why the encoder is holding back (WebRTC's qualityLimitationReason). */
  limited?: 'cpu' | 'bandwidth' | null
}

type Counters = { bytes: number; frames: number; ts: number }

/** Polls WebRTC stats for a video track once per second while `enabled`. */
export function useVideoStats(track: VideoTrack | undefined, enabled: boolean): VideoStats | null {
  const [stats, setStats] = useState<VideoStats | null>(null)

  useEffect(() => {
    if (!enabled || !track) return
    let prev: Counters | null = null
    let cancelled = false

    const tick = async () => {
      const now = performance.now()
      const next =
        track instanceof RemoteVideoTrack
          ? await remoteStats(track, prev, now)
          : track instanceof LocalVideoTrack
            ? await localStats(track, prev, now)
            : null
      if (!next || cancelled) return
      prev = next.counters
      if (next.stats) setStats(next.stats)
    }

    void tick()
    const timer = setInterval(() => void tick().catch(() => {}), 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
      setStats(null)
    }
  }, [track, enabled])

  return enabled && track ? stats : null
}

const perSecond = (now: number, then: number, prev: Counters | null, key: 'bytes' | 'frames') =>
  prev ? Math.max(0, (then - prev[key]) / ((now - prev.ts) / 1000)) : 0

async function remoteStats(track: RemoteVideoTrack, prev: Counters | null, now: number) {
  const s = await track.getReceiverStats()
  if (!s) return null
  const counters = { bytes: s.bytesReceived ?? 0, frames: s.framesDecoded ?? 0, ts: now }
  return {
    counters,
    stats: prev
      ? {
          width: s.frameWidth ?? 0,
          height: s.frameHeight ?? 0,
          fps: Math.round(perSecond(now, counters.frames, prev, 'frames')),
          bitrate: perSecond(now, counters.bytes, prev, 'bytes') * 8,
          codec: s.mimeType?.split('/')[1] ?? null,
        }
      : null,
  }
}

/**
 * Your own camera: what it captures (the `media-source` stat, there even when
 * nothing goes out) and the best layer actually sent. Layers nobody watches
 * are paused (dynacast), so alone in a call nothing is sent at all.
 */
async function localStats(track: LocalVideoTrack, prev: Counters | null, now: number) {
  const report = await track.sender?.getStats()
  if (!report) return null
  let source: Record<string, unknown> | null = null
  let bytes = 0
  let sent: { width: number; height: number; fps: number } | null = null
  let limited: VideoStats['limited'] = null
  for (const v of report.values() as Iterable<Record<string, unknown>>) {
    if (v.type === 'media-source' && v.kind === 'video') source = v
    if (v.type !== 'outbound-rtp') continue
    bytes += Number(v.bytesSent ?? 0)
    const width = Number(v.frameWidth ?? 0)
    // A paused layer keeps its last size but sends nothing.
    if (!width || v.active === false || !v.framesPerSecond) continue
    if (!sent || width > sent.width) {
      sent = { width, height: Number(v.frameHeight ?? 0), fps: Number(v.framesPerSecond) }
      const reason = v.qualityLimitationReason
      limited = reason === 'cpu' || reason === 'bandwidth' ? reason : null
    }
  }
  const settings = track.mediaStreamTrack.getSettings()
  const width = Number(source?.width ?? settings.width ?? 0)
  const height = Number(source?.height ?? settings.height ?? 0)
  const fps = Math.round(Number(source?.framesPerSecond ?? settings.frameRate ?? 0))
  const counters = { bytes, frames: 0, ts: now }
  return {
    counters,
    stats: prev
      ? {
          width,
          height,
          fps,
          bitrate: perSecond(now, bytes, prev, 'bytes') * 8,
          codec: track.codec ?? null,
          idle: !sent,
          // Only worth showing when it differs from the capture.
          sent:
            sent && (sent.width < width || Math.round(sent.fps) < fps - 2)
              ? { ...sent, fps: Math.round(sent.fps) }
              : null,
          limited,
        }
      : null,
  }
}

const LIMITED = { cpu: 'limitado pela CPU', bandwidth: 'limitado pela rede' } as const

export function formatStats(s: VideoStats): string {
  const mbps = s.bitrate / 1_000_000
  const rate = s.idle
    ? 'sem envio (ninguém assistindo)'
    : mbps >= 1
      ? `${mbps.toFixed(1)} Mbps`
      : `${Math.round(s.bitrate / 1000)} kbps`
  return [
    s.width ? `${s.width}×${s.height}` : null,
    `${s.fps} fps`,
    s.sent ? `envia ${s.sent.width}×${s.sent.height} a ${s.sent.fps} fps` : null,
    rate,
    s.limited ? LIMITED[s.limited] : null,
    s.codec?.toUpperCase(),
  ]
    .filter(Boolean)
    .join(' · ')
}
