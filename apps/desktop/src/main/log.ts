import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import { app } from 'electron'

/**
 * Logs under %APPDATA%\Share\logs, so a problem on someone else's PC leaves a
 * trace they can send. Also goes to the console. Matches electron-updater's
 * `Logger` interface (info/warn/error/debug).
 */

const MAX_BYTES = 1024 * 1024

export interface FileLog {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
  debug: (...args: unknown[]) => void
}

/** A log written to `<logs>/<fileName>` and the console, prefixed with `[tag]`. */
export function createLog(tag: string, fileName: string): FileLog {
  let file: string | null | undefined

  function logFile(): string | null {
    if (file !== undefined) return file
    try {
      const dir = app.getPath('logs')
      mkdirSync(dir, { recursive: true })
      file = join(dir, fileName)
    } catch {
      file = null
    }
    return file
  }

  function write(level: string, args: unknown[]) {
    const target = logFile()
    if (!target) return
    try {
      try {
        if (statSync(target).size > MAX_BYTES) renameSync(target, `${target}.old`)
      } catch {
        // No log yet.
      }
      appendFileSync(target, `${new Date().toISOString()} ${level} ${format(...args)}\n`)
    } catch {
      // Logging must never break the app.
    }
  }

  return {
    info: (...args) => {
      console.log(`[${tag}]`, ...args)
      write('INFO ', args)
    },
    warn: (...args) => {
      console.warn(`[${tag}]`, ...args)
      write('WARN ', args)
    },
    error: (...args) => {
      console.error(`[${tag}]`, ...args)
      write('ERROR', args)
    },
    debug: (...args) => write('DEBUG', args),
  }
}

export const updaterLog = createLog('updater', 'updater.log')
