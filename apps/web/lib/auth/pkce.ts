import { createHash, timingSafeEqual } from 'node:crypto'

/** S256 challenge for a PKCE verifier (base64url, no padding). */
export function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export function verifierMatches(verifier: string, challenge: string): boolean {
  const a = Buffer.from(challengeFor(verifier))
  const b = Buffer.from(challenge)
  return a.length === b.length && timingSafeEqual(a, b)
}
