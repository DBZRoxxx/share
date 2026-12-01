/**
 * Cuts a stretch of decoded audio into a 16-bit mono WAV: what the painel
 * uploads when the picked file is longer than a sound may be (or too heavy).
 * Mono keeps 10 s at 48 kHz under 1 MB, well inside the size limit.
 */

/** The part of an AudioBuffer this needs (so tests don't need WebAudio). */
export interface PcmSource {
  sampleRate: number
  length: number
  numberOfChannels: number
  getChannelData(channel: number): Float32Array
}

/** Cut edges fade over this long, so the cut doesn't click. */
const FADE_S = 0.005

export function encodeWav(source: PcmSource, startS: number, seconds: number): ArrayBuffer {
  const rate = source.sampleRate
  const from = Math.max(0, Math.min(source.length, Math.round(startS * rate)))
  const count = Math.max(0, Math.min(source.length - from, Math.round(seconds * rate)))
  const channels = Array.from({ length: source.numberOfChannels }, (_, c) =>
    source.getChannelData(c),
  )
  const fade = Math.max(1, Math.round(FADE_S * rate))
  const fadeIn = from > 0
  const fadeOut = from + count < source.length

  const out = new DataView(new ArrayBuffer(44 + count * 2))
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) out.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  out.setUint32(4, 36 + count * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  out.setUint32(16, 16, true) // fmt chunk size
  out.setUint16(20, 1, true) // PCM
  out.setUint16(22, 1, true) // mono
  out.setUint32(24, rate, true)
  out.setUint32(28, rate * 2, true) // bytes per second
  out.setUint16(32, 2, true) // bytes per frame
  out.setUint16(34, 16, true) // bits per sample
  text(36, 'data')
  out.setUint32(40, count * 2, true)

  for (let i = 0; i < count; i++) {
    let sum = 0
    for (const data of channels) sum += data[from + i] ?? 0
    let v = channels.length ? sum / channels.length : 0
    if (fadeIn && i < fade) v *= i / fade
    if (fadeOut && count - i <= fade) v *= (count - i - 1) / fade
    const clamped = Math.max(-1, Math.min(1, v))
    out.setInt16(44 + i * 2, Math.round(clamped * (clamped < 0 ? 0x8000 : 0x7fff)), true)
  }
  return out.buffer
}
