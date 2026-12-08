import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { MainSettings } from '../shared/ipc'

/** Settings the main process needs before/without the renderer (kept in userData). */
const DEFAULTS: MainSettings = {
  closeToTray: true,
  openAtLogin: true,
  trayHintShown: false,
  adminGames: true,
}

let cache: MainSettings | null = null
const file = () => join(app.getPath('userData'), 'settings.json')

export function getSettings(): MainSettings {
  if (cache) return cache
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as Partial<MainSettings>
    cache = {
      closeToTray: typeof raw.closeToTray === 'boolean' ? raw.closeToTray : DEFAULTS.closeToTray,
      openAtLogin: typeof raw.openAtLogin === 'boolean' ? raw.openAtLogin : DEFAULTS.openAtLogin,
      trayHintShown: raw.trayHintShown === true,
      adminGames: typeof raw.adminGames === 'boolean' ? raw.adminGames : DEFAULTS.adminGames,
    }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache
}

export function updateSettings(partial: Partial<MainSettings>): MainSettings {
  const next = { ...getSettings() }
  if (typeof partial.closeToTray === 'boolean') next.closeToTray = partial.closeToTray
  if (typeof partial.openAtLogin === 'boolean') next.openAtLogin = partial.openAtLogin
  if (typeof partial.trayHintShown === 'boolean') next.trayHintShown = partial.trayHintShown
  if (typeof partial.adminGames === 'boolean') next.adminGames = partial.adminGames
  cache = next
  try {
    writeFileSync(file(), JSON.stringify(next, null, 2))
  } catch (error) {
    console.error('[settings] save failed', error)
  }
  return next
}
