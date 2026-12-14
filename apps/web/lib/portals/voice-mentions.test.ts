import { describe, expect, it } from 'vitest'
import { outsideCall } from './mention-targets'

describe('outsideCall', () => {
  it('leaves out those in the call (the call chat tells them)', () => {
    expect(outsideCall(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c'])
  })

  it('keeps everyone when nobody is in the call (or LiveKit did not answer)', () => {
    expect(outsideCall(['a', 'b'], new Set())).toEqual(['a', 'b'])
  })
})
