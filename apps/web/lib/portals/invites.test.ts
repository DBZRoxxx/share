import { isInviteCode } from '@share/shared/portal'
import { describe, expect, it } from 'vitest'
import { createInviteCode, inviteExpiry, inviteState, inviteUsable } from './invites'

const NOW = Date.UTC(2026, 10, 28, 12)
const base = { uses: 0, maxUses: null, expiresAt: null, revokedAt: null }

describe('invites', () => {
  it('makes valid codes', () => {
    for (let i = 0; i < 50; i++) expect(isInviteCode(createInviteCode())).toBe(true)
  })

  it('expires, runs out and can be revoked', () => {
    expect(inviteUsable(base, NOW)).toBe('ok')
    expect(inviteUsable({ ...base, expiresAt: inviteExpiry(30, NOW - 31 * 60_000) }, NOW)).toBe(
      'expired',
    )
    expect(inviteUsable({ ...base, expiresAt: inviteExpiry(30, NOW) }, NOW)).toBe('ok')
    expect(inviteUsable({ ...base, uses: 5, maxUses: 5 }, NOW)).toBe('exhausted')
    expect(inviteUsable({ ...base, uses: 4, maxUses: 5 }, NOW)).toBe('ok')
    expect(inviteUsable({ ...base, revokedAt: new Date(NOW) }, NOW)).toBe('revoked')
    expect(inviteExpiry(null, NOW)).toBeNull()
  })

  it('tells members and people waiting apart', () => {
    const used = { ...base, uses: 1, maxUses: 1 }
    expect(inviteState(used, { pending: false }, NOW)).toBe('member')
    expect(inviteState(used, { pending: true }, NOW)).toBe('pending')
    expect(inviteState(used, null, NOW)).toBe('exhausted')
  })

  it('refuses whoever is banned, even with a good invite', () => {
    expect(inviteState(base, null, NOW, true)).toBe('banned')
  })
})
