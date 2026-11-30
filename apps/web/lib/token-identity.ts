import type { AccountErrorCode, ParticipantAccountMeta, ProfileStatus } from '@share/shared'

export interface SignedInAccount {
  userId: string
  nickname: string
  avatarUrl: string | null
  status: ProfileStatus
}

export type AccountState = 'none' | 'invalid' | 'unavailable' | SignedInAccount

export type TokenIdentity =
  | { ok: true; identity: string; name: string; metadata: string | undefined }
  | { ok: false; status: number; error: string; code?: AccountErrorCode }

/**
 * Who joins the LiveKit room. Signed-in callers join as their account: the
 * user id and the nickname from the database, never what the body claims.
 * Clients from before accounts send no session; they keep the old
 * self-chosen identity until ALLOW_LEGACY_IDENTITY is turned off.
 */
export function resolveTokenIdentity(
  account: AccountState,
  body: { identity: string; name: string },
  allowLegacy: boolean,
): TokenIdentity {
  if (account === 'unavailable') {
    return { ok: false, status: 503, error: 'Servidor indisponível, tente de novo.' }
  }
  if (account === 'invalid') {
    return {
      ok: false,
      status: 401,
      error: 'Sua sessão expirou. Entre de novo.',
      code: 'unauthorized',
    }
  }
  if (account === 'none') {
    if (!allowLegacy) {
      return {
        ok: false,
        status: 401,
        error: 'Entre com Google ou Discord para continuar.',
        code: 'unauthorized',
      }
    }
    return { ok: true, identity: body.identity, name: body.name, metadata: undefined }
  }
  const meta: ParticipantAccountMeta = {
    userId: account.userId,
    avatarUrl: account.avatarUrl,
    status: account.status,
  }
  return {
    ok: true,
    identity: account.userId,
    name: account.nickname,
    metadata: JSON.stringify(meta),
  }
}

export const legacyIdentityAllowed = () => process.env.ALLOW_LEGACY_IDENTITY !== 'false'
