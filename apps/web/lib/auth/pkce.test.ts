import { describe, expect, it } from 'vitest'
import { challengeFor, verifierMatches } from './pkce'

describe('pkce', () => {
  it('matches the RFC 7636 example', () => {
    expect(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    )
  })

  it('accepts only the verifier that made the challenge', () => {
    const challenge = challengeFor('a'.repeat(43))
    expect(verifierMatches('a'.repeat(43), challenge)).toBe(true)
    expect(verifierMatches('b'.repeat(43), challenge)).toBe(false)
    expect(verifierMatches('a'.repeat(43), 'short')).toBe(false)
  })
})
