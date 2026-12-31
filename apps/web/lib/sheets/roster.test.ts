import { CHARACTER_NAME_MAX } from '@share/shared/sheet'
import { describe, expect, it, vi } from 'vitest'
import { copyData, copyName } from './copy'
import { inPlayId, speakingId } from './in-play'

describe('inPlayId', () => {
  it('is the chosen character while it is theirs', () => {
    expect(inPlayId('b', ['a', 'b'])).toBe('b')
  })
  it('falls back to the oldest', () => {
    expect(inPlayId(null, ['a', 'b'])).toBe('a')
    expect(inPlayId('gone', ['a', 'b'])).toBe('a')
    expect(inPlayId('gone', [])).toBeNull()
  })
})

describe('speakingId', () => {
  it('is a Jogador’s character in play', () => {
    expect(speakingId('jogador', 'b', ['a', 'b'])).toBe('b')
    expect(speakingId('jogador', null, ['a', 'b'])).toBe('a')
  })
  it('is the Mestre’s only when chosen', () => {
    expect(speakingId('mestre', null, ['a', 'b'])).toBeNull()
    expect(speakingId('mestre', 'b', ['a', 'b'])).toBe('b')
    expect(speakingId('mestre', 'gone', ['a', 'b'])).toBeNull()
  })
  it('is nobody for an Espectador', () => {
    expect(speakingId('espectador', 'a', ['a'])).toBeNull()
  })
})

describe('copyName', () => {
  it('numbers the copies', () => {
    expect(copyName('Lyra', ['Lyra'])).toBe('Lyra (cópia)')
    expect(copyName('Lyra', ['Lyra', 'Lyra (cópia)'])).toBe('Lyra (cópia 2)')
    expect(copyName('Lyra (cópia)', ['Lyra (cópia)'])).toBe('Lyra (cópia 2)')
  })
  it('fits the limit without splitting an emoji', () => {
    const name = copyName('🐉'.repeat(CHARACTER_NAME_MAX / 2), [])
    expect(name.length).toBeLessThanOrEqual(CHARACTER_NAME_MAX)
    expect(name).toMatch(/^(🐉)+ \(cópia\)$/u)
  })
})

describe('copyData', () => {
  const url = 'https://x.public.blob.vercel-storage.com/characters/1/retrato-abc.webp'
  const names = { from: 'Lyra', to: 'Lyra (cópia)' }

  it('renames the sheet and gives images their own files', async () => {
    const copy = vi.fn(async () => 'https://new')
    expect(await copyData({ nome: 'Lyra', des: 16, retrato: url }, names, copy)).toEqual({
      nome: 'Lyra (cópia)',
      des: 16,
      retrato: 'https://new',
    })
    expect(copy).toHaveBeenCalledWith('retrato', url)
  })
  it('keeps another name written on the sheet and drops an image that fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const fail = async () => Promise.reject(new Error('down'))
    expect(await copyData({ nome: 'A Raposa', retrato: url }, names, fail)).toEqual({
      nome: 'A Raposa',
    })
  })
})
