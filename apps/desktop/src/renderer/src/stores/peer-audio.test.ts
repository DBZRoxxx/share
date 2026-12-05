import { describe, expect, it } from 'vitest'
import { peerAudioOf, peerGain, toggleMutePatch, updatePeerAudio } from './peer-audio'

describe('peerGain', () => {
  it('plays unknown people at 100%', () => {
    expect(peerGain(undefined)).toBe(1)
  })

  it('uses the volume, up to 200%', () => {
    expect(peerGain({ volume: 1.5, muted: false })).toBe(1.5)
  })

  it('is silent when muted, whatever the volume', () => {
    expect(peerGain({ volume: 2, muted: true })).toBe(0)
  })
})

describe('toggleMutePatch', () => {
  it('silences what is audible', () => {
    expect(toggleMutePatch(undefined)).toEqual({ muted: true })
    expect(toggleMutePatch({ volume: 0.3, muted: false })).toEqual({ muted: true })
  })

  it('unmutes back to the kept volume', () => {
    expect(toggleMutePatch({ volume: 0.3, muted: true })).toEqual({ muted: false })
  })

  it('brings a volume dragged to 0 back to 100%', () => {
    expect(toggleMutePatch({ volume: 0, muted: false })).toEqual({ volume: 1, muted: false })
    expect(toggleMutePatch({ volume: 0, muted: true })).toEqual({ volume: 1, muted: false })
  })
})

describe('updatePeerAudio', () => {
  it('stores a new volume', () => {
    expect(updatePeerAudio({}, 'a', { volume: 1.8 })).toEqual({ a: { volume: 1.8, muted: false } })
  })

  it('clamps to 0–200%', () => {
    expect(updatePeerAudio({}, 'a', { volume: 3 }).a?.volume).toBe(2)
    expect(updatePeerAudio({}, 'a', { volume: -1 }).a?.volume).toBe(0)
  })

  it('keeps the volume while muted and restores it on unmute', () => {
    const muted = updatePeerAudio({ a: { volume: 0.4, muted: false } }, 'a', { muted: true })
    expect(muted.a).toEqual({ volume: 0.4, muted: true })
    expect(peerAudioOf(updatePeerAudio(muted, 'a', { muted: false }), 'a')).toEqual({
      volume: 0.4,
      muted: false,
    })
  })

  it('drops people back at the default', () => {
    const map = { a: { volume: 1.2, muted: false }, b: { volume: 0.5, muted: false } }
    expect(updatePeerAudio(map, 'a', { volume: 1 })).toEqual({ b: { volume: 0.5, muted: false } })
  })

  it('leaves the original map untouched', () => {
    const map = { a: { volume: 0.5, muted: false } }
    updatePeerAudio(map, 'a', { muted: true })
    expect(map.a.muted).toBe(false)
  })
})
