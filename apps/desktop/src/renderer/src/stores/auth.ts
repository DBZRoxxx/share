import {
  AUTH_ERROR_MESSAGES,
  authStartUrl,
  type AuthErrorCode,
  type AuthLinkResult,
  type AuthProvider,
  type MeResponse,
  type Profile,
  type ProfileUpdate,
} from '@share/shared'
import { toast } from 'sonner'
import { create } from 'zustand'
import { accountApi, AccountError } from '@/lib/account-api'
import { WEB_URL } from '@/lib/config'
import { usePrefs } from './prefs'

/**
 * The signed-in account. Accounts come only from Google or Discord: the app
 * opens the provider in the browser and gets a one-time code back through a
 * share:// link (see @share/shared auth-link), then trades it for a session.
 */

export type AuthStatus = 'loading' | 'signedOut' | 'needsProfile' | 'ready'

interface AuthState {
  status: AuthStatus
  token: string | null
  profile: Profile | null
  providers: AuthProvider[]
  /** Sign-in waiting for the browser to come back. */
  pending: AuthProvider | null
  error: string | null
  init: () => Promise<void>
  signIn: (provider: AuthProvider) => Promise<void>
  linkProvider: (provider: AuthProvider) => Promise<void>
  unlinkProvider: (provider: AuthProvider) => Promise<void>
  handleAuthLink: (result: AuthLinkResult) => Promise<void>
  updateProfile: (update: ProfileUpdate & { onboarded?: true }) => Promise<void>
  uploadAvatar: (image: Blob) => Promise<void>
  signOut: () => Promise<void>
  /** The server rejected the session: back to the sign-in screen. */
  expire: (message?: string) => void
}

const TOKEN_KEY = 'share-session'
/** Last known account, so the app opens offline too. */
const ACCOUNT_KEY = 'share-account'
/** Which build gets the browser's answer: dev builds use their own scheme. */
const APP_SCHEME = import.meta.env.DEV ? 'share-dev' : 'share'

/** PKCE verifier of the sign-in in progress; only this app instance knows it. */
let pendingVerifier: string | null = null

function randomVerifier(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return base64url(bytes)
}

function base64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

function readCachedAccount(): MeResponse | null {
  try {
    const raw = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as MeResponse | null
    return raw?.profile?.id ? raw : null
  } catch {
    return null
  }
}

function statusFor(me: MeResponse): AuthStatus {
  return me.profile.onboarded ? 'ready' : 'needsProfile'
}

/** The rest of the app still reads the display name from prefs. */
function syncName(profile: Profile | null) {
  if (profile && usePrefs.getState().name !== profile.nickname)
    usePrefs.getState().set({ name: profile.nickname })
}

export const useAuth = create<AuthState>()((set, get) => {
  const apply = (me: MeResponse, token = get().token) => {
    syncName(me.profile)
    localStorage.setItem(ACCOUNT_KEY, JSON.stringify(me))
    set({ token, profile: me.profile, providers: me.providers, status: statusFor(me), error: null })
  }

  const dropSession = (message?: string) => {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(ACCOUNT_KEY)
    set({
      status: 'signedOut',
      token: null,
      profile: null,
      providers: [],
      pending: null,
      error: message ?? null,
    })
  }

  /** Runs an authenticated call; a 401 means the session is gone. */
  const authed = async <T>(fn: (token: string) => Promise<T>): Promise<T> => {
    const token = get().token
    if (!token) throw new AccountError('Entre de novo.', 401, 'unauthorized')
    try {
      return await fn(token)
    } catch (error) {
      if (error instanceof AccountError && error.status === 401)
        dropSession('Sua sessão expirou. Entre de novo.')
      throw error
    }
  }

  const openBrowser = async (provider: AuthProvider, intent?: string) => {
    if (!WEB_URL) throw new Error('Este build do app não tem servidor configurado.')
    pendingVerifier = randomVerifier()
    const challenge = await challengeFor(pendingVerifier)
    set({ pending: provider, error: null })
    await window.share.app.openExternal(
      authStartUrl(WEB_URL, provider, { challenge, app: APP_SCHEME, intent }),
    )
  }

  return {
    status: 'loading',
    token: null,
    profile: null,
    providers: [],
    pending: null,
    error: null,

    init: async () => {
      const token = localStorage.getItem(TOKEN_KEY)
      if (!token) return set({ status: 'signedOut' })
      set({ token })
      try {
        apply(await accountApi.me(token), token)
      } catch (error) {
        if (error instanceof AccountError && error.status === 401) return dropSession()
        // Offline or server down: keep the session and use the last known account.
        const cached = readCachedAccount()
        if (cached) return apply(cached, token)
        set({ status: 'signedOut', error: error instanceof Error ? error.message : String(error) })
      }
    },

    signIn: (provider) => openBrowser(provider),

    linkProvider: async (provider) => {
      const { intent } = await authed((t) => accountApi.linkIntent(t))
      await openBrowser(provider, intent)
    },

    unlinkProvider: async (provider) => {
      apply(await authed((t) => accountApi.unlink(t, provider)))
    },

    handleAuthLink: async (result) => {
      const verifier = pendingVerifier
      const signedIn = get().status === 'ready'
      if (!verifier) {
        // Nothing started here, e.g. a reopened browser tab of an earlier sign-in.
        if (!signedIn && 'code' in result)
          set({ error: 'Esse link de login não foi aberto por este app. Comece de novo.' })
        return
      }
      const fail = (message: string) => {
        set({ pending: null, error: message })
        if (signedIn) toast.error(message)
      }
      if ('error' in result) {
        pendingVerifier = null
        return fail(
          AUTH_ERROR_MESSAGES[result.error as AuthErrorCode] ??
            'Não deu para entrar. Tente de novo.',
        )
      }
      try {
        const session = await accountApi.exchange(result.code, verifier)
        if (pendingVerifier === verifier) {
          pendingVerifier = null
          set({ pending: null })
        }
        const previous = get().token
        localStorage.setItem(TOKEN_KEY, session.token)
        apply(session, session.token)
        // Linking a provider also issues a session; the old one is no longer needed.
        if (previous && previous !== session.token)
          void accountApi.logout(previous).catch(() => undefined)
        if (signedIn) toast.success('Conta conectada.')
        else void claimLegacyRooms(session.token)
      } catch (error) {
        // Already signed in by another link, or a newer sign-in started: nothing to report.
        if (pendingVerifier !== verifier) return
        // Keep the verifier: an old code from a reopened tab must not end the sign-in in
        // progress, whose own link can still arrive.
        fail(error instanceof Error ? error.message : String(error))
      }
    },

    updateProfile: async (update) => {
      apply(await authed((t) => accountApi.update(t, update)))
    },

    uploadAvatar: async (image) => {
      apply(await authed((t) => accountApi.uploadAvatar(t, image)))
    },

    signOut: async () => {
      const token = get().token
      dropSession()
      if (token) await accountApi.logout(token).catch(() => undefined)
    },

    expire: (message) => dropSession(message ?? 'Sua sessão expirou. Entre de novo.'),
  }
})

/**
 * Rooms created before accounts belong to this install's old random identity:
 * move them to the account so the owner keeps managing passwords. Runs once.
 */
async function claimLegacyRooms(token: string) {
  const prefs = usePrefs.getState()
  const rooms = prefs.recentRooms
    .filter((r) => r.createdByMe && r.ownerKey)
    .map((r) => ({ roomId: r.id, ownerKey: r.ownerKey! }))
  if (!rooms.length) return
  try {
    const { rooms: claimed } = await accountApi.claimRooms(token, prefs.identity, rooms)
    for (const { roomId, ownerKey } of claimed)
      usePrefs.getState().updateRecentRoom(roomId, { ownerKey })
  } catch (error) {
    console.warn('could not move rooms to the account', error)
  }
}

// Dev only: swapping this store in place on a hot update would leave the app on
// the splash screen (init already ran), so reload the window instead.
if (import.meta.hot) import.meta.hot.accept(() => window.location.reload())
