import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { net } from 'electron'
import type { FoundryLocalStatus, FoundryWorld } from '../shared/ipc'

/**
 * Foundry VTT installed on this computer. When a mesa's Foundry address points
 * here (localhost, the LAN IP, or a VPN IP like Radmin/Hamachi) and nothing
 * answers, Share offers to start Foundry straight into a world (`--world`), so
 * the Mestre does not have to open it by hand before the session.
 */

const LOCAL_APP_DATA =
  process.env['LOCALAPPDATA'] ?? join(process.env['USERPROFILE'] ?? '', 'AppData', 'Local')

function executable(): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          join(
            LOCAL_APP_DATA,
            'Programs',
            'Foundry Virtual Tabletop',
            'Foundry Virtual Tabletop.exe',
          ),
          join(
            process.env['ProgramFiles'] ?? 'C:\\Program Files',
            'Foundry Virtual Tabletop',
            'Foundry Virtual Tabletop.exe',
          ),
          join(
            process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
            'Foundry Virtual Tabletop',
            'Foundry Virtual Tabletop.exe',
          ),
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Foundry Virtual Tabletop.app/Contents/MacOS/Foundry Virtual Tabletop']
        : []
  return candidates.find((p) => existsSync(p)) ?? null
}

/** Foundry's own settings: where its data lives and which port it uses. */
function options(): { dataPath: string; port: number } {
  const configDir =
    process.platform === 'darwin'
      ? join(process.env['HOME'] ?? '', 'Library', 'Application Support', 'FoundryVTT')
      : join(LOCAL_APP_DATA, 'FoundryVTT')
  let dataPath = configDir
  let port = 30000
  try {
    const raw = JSON.parse(readFileSync(join(configDir, 'Config', 'options.json'), 'utf8')) as {
      dataPath?: unknown
      port?: unknown
    }
    if (typeof raw.dataPath === 'string' && raw.dataPath) dataPath = raw.dataPath
    if (typeof raw.port === 'number') port = raw.port
  } catch {
    // No options yet: Foundry's defaults.
  }
  return { dataPath, port }
}

function worlds(dataPath: string): FoundryWorld[] {
  const dir = join(dataPath, 'Data', 'worlds')
  let names: string[] = []
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  const out: FoundryWorld[] = []
  for (const name of names) {
    try {
      const w = JSON.parse(readFileSync(join(dir, name, 'world.json'), 'utf8')) as {
        id?: string
        title?: string
        system?: string
        lastPlayed?: string
      }
      const id = w.id ?? name
      if (!/^[a-z0-9-_]+$/i.test(id)) continue
      const played = w.lastPlayed ? Date.parse(w.lastPlayed) : NaN
      out.push({
        id,
        title: w.title ?? id,
        system: w.system ?? '',
        lastPlayed: Number.isFinite(played) ? played : 0,
      })
    } catch {
      // Not a world folder.
    }
  }
  return out.sort((a, b) => b.lastPlayed - a.lastPlayed)
}

/** The address points at this computer (any of its own IPs, VPN ones included). */
function isThisComputer(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || /^127\./.test(host))
    return true
  for (const list of Object.values(networkInterfaces())) {
    for (const nic of list ?? []) if (nic.address.toLowerCase() === host) return true
  }
  return false
}

/** Whether a Foundry server answers at `url` (any HTTP response counts). */
async function answers(url: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 2500)
  try {
    const res = await net.fetch(url, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
    })
    return res.status > 0
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function foundryLocalStatus(url: unknown): Promise<FoundryLocalStatus> {
  let parsed: URL | null = null
  try {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) parsed = new URL(url)
  } catch {
    parsed = null
  }
  const local = !!parsed && isThisComputer(parsed.hostname)
  const exe = local ? executable() : null
  const opts = exe ? options() : null
  return {
    local,
    installed: !!exe,
    running: parsed ? await answers(parsed.toString()) : false,
    worlds: opts ? worlds(opts.dataPath) : [],
  }
}

/** Starts Foundry (straight into `worldId` when given). Only for an address on this computer. */
export async function launchFoundry(
  url: unknown,
  worldId: unknown,
): Promise<{ ok: boolean; error?: string }> {
  const status = await foundryLocalStatus(url)
  if (!status.local) return { ok: false, error: 'O endereço do Foundry não é deste computador.' }
  const exe = executable()
  if (!exe) return { ok: false, error: 'O Foundry VTT não está instalado neste computador.' }
  if (status.running) return { ok: true }
  const args: string[] = []
  if (typeof worldId === 'string' && status.worlds.some((w) => w.id === worldId)) {
    args.push(`--world=${worldId}`)
  }
  const port = Number(new URL(url as string).port || 0)
  if (port && port !== options().port) args.push(`--port=${port}`)
  try {
    const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false })
    child.unref()
    return { ok: true }
  } catch (error) {
    console.error('[foundry] launch failed', error)
    return { ok: false, error: 'Não deu para abrir o Foundry.' }
  }
}
