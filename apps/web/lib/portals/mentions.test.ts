import { describe, expect, it } from 'vitest'
import { mentionTargets } from './mention-targets'

const viewers = [
  { id: 'a', nickname: 'Ana' },
  { id: 'b', nickname: 'Bruno' },
  { id: 'c', nickname: 'Carla Dias' },
]

describe('mentionTargets', () => {
  it('mentions viewers by nickname, never the author', () => {
    expect(
      mentionTargets([{ seq: 1, text: 'oi @bruno e @Carla Dias e @ana' }], viewers, 'a', true),
    ).toEqual({ 1: ['b', 'c'] })
  })

  it('pings every viewer with @here only when allowed', () => {
    const texts = [{ seq: 2, text: '@here sessão hoje' }]
    expect(mentionTargets(texts, viewers, 'a', true)).toEqual({ 2: ['b', 'c'] })
    expect(mentionTargets(texts, viewers, 'a', false)).toEqual({})
  })

  it('ignores people who cannot see the channel', () => {
    expect(mentionTargets([{ seq: 3, text: '@Daniel ei' }], viewers, 'a', true)).toEqual({})
  })
})
