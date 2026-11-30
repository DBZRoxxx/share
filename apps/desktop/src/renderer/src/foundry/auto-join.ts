import { useEffect, useRef, type RefObject } from 'react'
import { toast } from 'sonner'

/**
 * Enters Foundry for the person: on Foundry's "Join Game Session" page it fills
 * in the login they used at this mesa before (kept on this computer, see
 * main/foundry-logins.ts) and joins. The Mestre without a saved login tries
 * Foundry's default GM user. Whatever the person types and joins with is
 * remembered for next time.
 */

/** Foundry's default name for the world's Gamemaster user. */
export const DEFAULT_GM_USER = 'Gamemaster'
const MARK = '__share_foundry_join__'

interface Credentials {
  username: string
  password: string
}

/** Runs inside Foundry's page: hooks the join form, fills it and (once) joins. */
export function joinScript(creds: Credentials | null, submit: boolean): string {
  return `(async (creds, submit, MARK) => {
  const find = () => document.getElementById('join-game-form') || document.querySelector('form[name=join]')
  let form = find()
  for (let i = 0; i < 50 && !form; i++) {
    await new Promise((r) => setTimeout(r, 200))
    form = find()
  }
  if (!form) return 'no-form'
  const user = form.querySelector('input[name=username]')
  const select = form.querySelector('select[name=userid]')
  const pass = form.querySelector('input[name=password]')
  if (!form.dataset.shareJoin) {
    form.dataset.shareJoin = '1'
    form.addEventListener('submit', () => {
      const username = user ? user.value : select ? (select.selectedOptions[0]?.textContent || '').trim() : ''
      console.info(MARK + JSON.stringify({ username, password: pass ? pass.value : '' }))
    }, true)
  }
  if (!creds) return 'hooked'
  const set = (el, value) => {
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  if (user) set(user, creds.username)
  else if (select) {
    const want = creds.username.trim().toLowerCase()
    const option = [...select.options].find((o) => !o.disabled && o.textContent.trim().toLowerCase() === want)
    if (!option) return 'no-user'
    set(select, option.value)
  }
  if (pass) set(pass, creds.password)
  if (!submit) {
    const field = pass || user || select
    if (field) field.focus()
    return 'filled'
  }
  const button = form.querySelector('button[name=join], button[type=submit]')
  if (button) button.click()
  else form.requestSubmit()
  return 'joined'
})(${JSON.stringify(creds)}, ${submit}, ${JSON.stringify(MARK)})`
}

const urlOf = (raw: string): URL | null => {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

type View = HTMLElement & {
  getURL: () => string
  executeJavaScript: (code: string) => Promise<unknown>
}

/**
 * Hooks Foundry's join page inside the mesa's webview. `loginKey` is
 * `<shareUserId>:<channelId>`: one remembered login per person and mesa.
 */
export function useFoundryAutoJoin(
  ref: RefObject<View | null>,
  loginKey: string,
  isMestre: boolean,
) {
  const mestre = useRef(isMestre)
  useEffect(() => {
    mestre.current = isMestre
  }, [isMestre])

  useEffect(() => {
    const view = ref.current
    const api = window.share.foundry?.login
    if (!view) return
    /** Joined automatically once in this page's life: never loop on a wrong password. */
    let tried = false
    /** What the person (or Share) joined with, until Foundry lets them in. */
    let pending: Credentials | null = null

    const onConsole = (e: Event) => {
      const message = (e as Event & { message?: string }).message ?? ''
      if (!message.startsWith(MARK)) return
      try {
        const c = JSON.parse(message.slice(MARK.length)) as Partial<Credentials>
        if (typeof c.username === 'string' && c.username.trim()) {
          pending = { username: c.username.trim(), password: String(c.password ?? '') }
        }
      } catch {
        // Not ours.
      }
    }

    const remember = (origin: string, joined: Credentials) => {
      if (!api) return
      void api.get(loginKey).then((saved) => {
        const same =
          saved?.origin === origin &&
          saved.username === joined.username &&
          saved.password === joined.password
        if (same) return
        void api.set(loginKey, { origin, ...joined })
        toast(`O Share vai entrar no Foundry como ${joined.username} nesta mesa.`, {
          description: 'Guardado só neste computador.',
          action: { label: 'Esquecer', onClick: () => void api.forget(loginKey) },
        })
      })
    }

    const join = async (origin: string) => {
      const saved = api ? await api.get(loginKey).catch(() => null) : null
      const creds: Credentials | null =
        saved && saved.origin === origin
          ? { username: saved.username, password: saved.password }
          : mestre.current
            ? { username: DEFAULT_GM_USER, password: '' }
            : null
      const submit = !!creds && !tried
      if (submit) tried = true
      await view.executeJavaScript(joinScript(creds, submit)).catch(() => undefined)
    }

    const onReady = () => {
      const url = urlOf(view.getURL())
      if (!url) return
      if (/\/game\/?$/.test(url.pathname)) {
        // In: remember what got them in.
        tried = false
        const joined = pending
        pending = null
        if (joined) remember(url.origin, joined)
        return
      }
      if (/\/join\/?$/.test(url.pathname)) void join(url.origin)
    }

    view.addEventListener('console-message', onConsole)
    view.addEventListener('dom-ready', onReady)
    return () => {
      view.removeEventListener('console-message', onConsole)
      view.removeEventListener('dom-ready', onReady)
    }
  }, [ref, loginKey])
}
