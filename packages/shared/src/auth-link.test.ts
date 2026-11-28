import { describe, expect, it } from 'vitest'
import {
  authDeepLink,
  authExchangeSchema,
  authStartQuerySchema,
  authStartUrl,
  isAuthScheme,
  parseAuthLink,
} from './auth-link'

const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
const CODE = 'abc123-DEF_456ghijklmnop'

describe('auth link', () => {
  it('builds the start URL', () => {
    const url = new URL(
      authStartUrl('https://share.example', 'discord', { challenge: CHALLENGE, app: 'share-dev' }),
    )
    expect(url.pathname).toBe('/api/auth/discord/start')
    expect(authStartQuerySchema.parse(Object.fromEntries(url.searchParams))).toEqual({
      challenge: CHALLENGE,
      app: 'share-dev',
    })
  })

  it('round-trips a code through the deep link', () => {
    const link = authDeepLink('share', { code: CODE })
    expect(link).toBe(`share://auth/callback?code=${CODE}`)
    expect(parseAuthLink(link)).toEqual({ code: CODE })
  })

  it('reports errors', () => {
    expect(parseAuthLink(authDeepLink('share-dev', { error: 'cancelled' }))).toEqual({
      error: 'cancelled',
    })
  })

  it('ignores other links and schemes', () => {
    expect(parseAuthLink('share://join/k7mq2xp9tn')).toBeNull()
    expect(parseAuthLink(`https://auth/callback?code=${CODE}`)).toBeNull()
    expect(parseAuthLink(`evil://auth/callback?code=${CODE}`)).toBeNull()
    expect(parseAuthLink('not a url')).toBeNull()
  })

  it('validates the exchange body', () => {
    expect(authExchangeSchema.safeParse({ code: CODE, verifier: 'v'.repeat(43) }).success).toBe(
      true,
    )
    expect(authExchangeSchema.safeParse({ code: 'short', verifier: 'v'.repeat(43) }).success).toBe(
      false,
    )
    expect(authExchangeSchema.safeParse({ code: CODE, verifier: 'v'.repeat(10) }).success).toBe(
      false,
    )
  })

  it('only accepts known schemes', () => {
    expect(isAuthScheme('share')).toBe(true)
    expect(isAuthScheme('javascript')).toBe(false)
  })
})
