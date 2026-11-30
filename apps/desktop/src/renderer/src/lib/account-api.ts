import type {
  AuthProvider,
  ClaimRoomsResponse,
  ErrorResponse,
  MeResponse,
  ProfileUpdate,
  SessionResponse,
} from '@share/shared'
import { WEB_URL } from './config'

/** Calls to the account endpoints of the web app (apps/web/app/api/{auth,me,account}). */

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: ErrorResponse['code'],
  ) {
    super(message)
  }
}

async function call<T>(
  path: string,
  init: RequestInit & { token?: string | null } = {},
): Promise<T> {
  if (!WEB_URL) throw new AccountError('Este build do app não tem servidor configurado.', 0)
  const { token, headers, ...rest } = init
  let res: Response
  try {
    res = await fetch(`${WEB_URL}${path}`, {
      ...rest,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      signal: rest.signal ?? AbortSignal.timeout(20_000),
    })
  } catch {
    throw new AccountError('Não foi possível falar com o servidor. Verifique sua internet.', 0)
  }
  if (res.status === 204) return undefined as T
  const body = (await res.json().catch(() => null)) as (T & ErrorResponse) | null
  if (!res.ok) {
    throw new AccountError(
      body?.error ?? `Erro no servidor (${res.status}).`,
      res.status,
      body?.code,
    )
  }
  return body as T
}

const jsonBody = (body: unknown) => ({
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

export const accountApi = {
  exchange: (code: string, verifier: string) =>
    call<SessionResponse>('/api/auth/exchange', {
      method: 'POST',
      ...jsonBody({ code, verifier }),
    }),

  me: (token: string) => call<MeResponse>('/api/me', { token }),

  update: (token: string, update: ProfileUpdate & { onboarded?: true }) =>
    call<MeResponse>('/api/me', { method: 'PATCH', token, ...jsonBody(update) }),

  nicknameAvailable: (token: string, value: string, signal?: AbortSignal) =>
    call<{ available: boolean; error?: string }>(
      `/api/me/nickname?value=${encodeURIComponent(value)}`,
      {
        token,
        signal,
      },
    ),

  uploadAvatar: (token: string, image: Blob) =>
    call<MeResponse>('/api/me/avatar', {
      method: 'POST',
      token,
      body: image,
      headers: { 'Content-Type': image.type },
    }),

  linkIntent: (token: string) =>
    call<{ intent: string }>('/api/auth/link', { method: 'POST', token }),

  unlink: (token: string, provider: AuthProvider) =>
    call<MeResponse>(`/api/me/accounts/${provider}`, { method: 'DELETE', token }),

  logout: (token: string) => call<void>('/api/auth/logout', { method: 'POST', token }),

  claimRooms: (
    token: string,
    legacyIdentity: string,
    rooms: { roomId: string; ownerKey: string }[],
  ) =>
    call<ClaimRoomsResponse>('/api/account/claim-rooms', {
      method: 'POST',
      token,
      ...jsonBody({ legacyIdentity, rooms }),
    }),
}
