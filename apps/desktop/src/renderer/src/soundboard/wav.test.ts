import { describe, expect, it } from 'vitest'
import { encodeWav, type PcmSource } from './wav'

function source(rate: number, channels: number[][]): PcmSource {
  return {
    sampleRate: rate,
    length: channels[0]!.length,
    numberOfChannels: channels.length,
    getChannelData: (c) => Float32Array.from(channels[c]!),
  }
}

const ascii = (view: DataView, at: number, n: number) =>
  String.fromCharCode(...Array.from({ length: n }, (_, i) => view.getUint8(at + i)))

describe('encodeWav', () => {
  it('writes a 16-bit mono PCM header', () => {
    const wav = new DataView(encodeWav(source(8000, [[0, 0.5, -0.5, 1]]), 0, 1))
    expect(ascii(wav, 0, 4)).toBe('RIFF')
    expect(ascii(wav, 8, 8)).toBe('WAVEfmt ')
    expect(wav.getUint16(20, true)).toBe(1)
    expect(wav.getUint16(22, true)).toBe(1)
    expect(wav.getUint32(24, true)).toBe(8000)
    expect(wav.getUint16(34, true)).toBe(16)
    expect(ascii(wav, 36, 4)).toBe('data')
    expect(wav.getUint32(40, true)).toBe(8)
    expect(wav.byteLength).toBe(44 + 8)
    expect([0, 1, 2, 3].map((i) => wav.getInt16(44 + i * 2, true))).toEqual([
      0, 16384, -16384, 32767,
    ])
  })

  it('mixes channels down to mono', () => {
    const wav = new DataView(encodeWav(source(8000, [[1], [0]]), 0, 1))
    expect(wav.getInt16(44, true)).toBe(Math.round(0.5 * 0x7fff))
  })

  it('cuts the stretch asked for, fading the cut edges', () => {
    const rate = 1000
    const flat = Array.from({ length: 3 * rate }, () => 0.5)
    const wav = new DataView(encodeWav(source(rate, [flat]), 1, 1))
    expect(wav.getUint32(40, true)).toBe(rate * 2)
    // Starts from silence and ends in silence, full level in the middle.
    expect(wav.getInt16(44, true)).toBe(0)
    expect(wav.getInt16(44 + (rate - 1) * 2, true)).toBe(0)
    expect(wav.getInt16(44 + (rate / 2) * 2, true)).toBe(Math.round(0.5 * 0x7fff))
  })

  it('stops at the end of the audio', () => {
    const wav = new DataView(encodeWav(source(1000, [[0.1, 0.2, 0.3]]), 0.002, 10))
    expect(wav.getUint32(40, true)).toBe(2)
  })
})
