import { parseParticipantMeta } from '@share/shared'
import { describe, expect, it } from 'vitest'
import { resolveTokenIdentity } from './token-identity'

const body = { identity: 'legacy-install-id', name: 'Apelido antigo' }
const account = {
  userId: '6f1c2a4e-1111-4c22-9a33-123456789abc',
  nickname: 'Bruna_Ladina',
  avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.png',
  status: 'ocupado' as const,
}

describe('resolveTokenIdentity', () => {
  it('uses the account, not what the body claims', () => {
    const r = resolveTokenIdentity(account, body, true)
    expect(r).toMatchObject({ ok: true, identity: account.userId, name: 'Bruna_Ladina' })
    if (!r.ok) throw new Error('expected ok')
    expect(parseParticipantMeta(r.metadata)).toEqual({
      userId: account.userId,
      avatarUrl: account.avatarUrl,
      status: 'ocupado',
    })
  })

  it('keeps old clients working while legacy is allowed', () => {
    expect(resolveTokenIdentity('none', body, true)).toEqual({
      ok: true,
      identity: 'legacy-install-id',
      name: 'Apelido antigo',
      metadata: undefined,
    })
  })

  it('requires an account once legacy is off', () => {
    expect(resolveTokenIdentity('none', body, false)).toMatchObject({
      ok: false,
      status: 401,
      code: 'unauthorized',
    })
  })

  it('rejects expired sessions instead of falling back', () => {
    expect(resolveTokenIdentity('invalid', body, true)).toMatchObject({ ok: false, status: 401 })
    expect(resolveTokenIdentity('unavailable', body, true)).toMatchObject({
      ok: false,
      status: 503,
    })
  })
})
