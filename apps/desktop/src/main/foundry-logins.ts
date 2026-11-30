import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type { FoundryLogin } from '../shared/ipc'

/**
 * The Foundry login (user name and password) each person used at each mesa,
 * on this computer only, so Share can enter Foundry for them next time.
 * Passwords are encrypted with the OS keychain (safeStorage); without it only
 * the user name is kept.
 */

interface Stored {
  origin: string
  username: string
  /** base64 of safeStorage.encryptString(password). */
  password: string | null
}

const file = () => join(app.getPath('userData'), 'foundry-logins.json')
const KEY = /^[a-z0-9-]{1,64}:[a-z0-9-]{1,64}$/i
const MAX = 256

function readAll(): Record<string, Stored> {
  try {
    if (!existsSync(file())) return {}
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as unknown
    return raw && typeof raw === 'object' ? (raw as Record<string, Stored>) : {}
  } catch {
    return {}
  }
}

function writeAll(all: Record<string, Stored>): void {
  writeFileSync(file(), JSON.stringify(all), { encoding: 'utf8', mode: 0o600 })
}

const text = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length <= max ? v : null

const originOf = (v: unknown): string | null => {
  try {
    const url = new URL(String(v))
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

export function getFoundryLogin(key: unknown): FoundryLogin | null {
  if (typeof key !== 'string' || !KEY.test(key)) return null
  const saved = readAll()[key]
  if (!saved) return null
  let password = ''
  if (saved.password) {
    try {
      password = safeStorage.decryptString(Buffer.from(saved.password, 'base64'))
    } catch {
      password = ''
    }
  }
  return { origin: saved.origin, username: saved.username, password }
}

export function setFoundryLogin(key: unknown, login: unknown): void {
  if (typeof key !== 'string' || !KEY.test(key) || !login || typeof login !== 'object') return
  const { origin, username, password } = login as Record<string, unknown>
  const o = originOf(origin)
  const u = text(username, 128)?.trim()
  const p = text(password, 512) ?? ''
  if (!o || !u) return
  const all = readAll()
  delete all[key]
  all[key] = {
    origin: o,
    username: u,
    password:
      p && safeStorage.isEncryptionAvailable()
        ? safeStorage.encryptString(p).toString('base64')
        : null,
  }
  // Keep the newest logins only.
  const keys = Object.keys(all)
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) delete all[old]
  writeAll(all)
}

export function forgetFoundryLogin(key: unknown): void {
  if (typeof key !== 'string' || !KEY.test(key)) return
  const all = readAll()
  if (!(key in all)) return
  delete all[key]
  writeAll(all)
}
