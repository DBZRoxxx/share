import type { FoundryAddress } from '@share/shared/foundry'
import type { FoundryLocalStatus } from '@shared/ipc'
import { Loader2, Play } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

const WORLD_KEY = 'share-foundry-world:'
const START_TIMEOUT_MS = 90_000

/** The world last chosen for a mesa (this computer only). */
const savedWorld = (channelId: string) => localStorage.getItem(WORLD_KEY + channelId)

/** The world to start for a mesa: the one chosen before, else the last played. */
export function defaultWorld(channelId: string, status: FoundryLocalStatus): string | null {
  const saved = savedWorld(channelId)
  return status.worlds.some((w) => w.id === saved) ? saved : (status.worlds[0]?.id ?? null)
}

/**
 * Foundry VTT on this computer for a mesa's address: whether the address is
 * this machine, Foundry is installed and its server answers. Re-checks every
 * `pollMs` while mounted (0: once).
 */
export function useLocalFoundry(address: FoundryAddress | null, pollMs = 0) {
  const [status, setStatus] = useState<FoundryLocalStatus | null>(null)
  const url = address?.host === 'server' ? address.url : null
  const check = useCallback(async () => {
    const api = window.share.foundry
    if (!url || !api) return null
    const next = await api.status(url).catch(() => null)
    setStatus(next)
    return next
  }, [url])
  useEffect(() => {
    if (!url || !window.share.foundry) return
    let alive = true
    const run = () => void check().then((s) => (alive ? s : null))
    run()
    const timer = pollMs ? setInterval(run, pollMs) : null
    return () => {
      alive = false
      if (timer) clearInterval(timer)
    }
  }, [url, pollMs, check])
  return { status: url ? status : null, check }
}

/** Whether Share can start Foundry here for this address right now. */
export const canStartHere = (s: FoundryLocalStatus | null) =>
  !!s && s.local && s.installed && !s.running

/**
 * Starts Foundry on this computer, straight into a world, and waits until its
 * server answers. Resolves true when it is up.
 */
export async function startLocalFoundry(
  channelId: string,
  url: string,
  worldId: string | null,
): Promise<boolean> {
  const api = window.share.foundry
  if (!api) return false
  if (worldId) localStorage.setItem(WORLD_KEY + channelId, worldId)
  const result = await api.launch(url, worldId)
  if (!result.ok) {
    toast.error(result.error ?? 'Não deu para abrir o Foundry.')
    return false
  }
  const until = Date.now() + START_TIMEOUT_MS
  while (Date.now() < until) {
    const s = await api.status(url).catch(() => null)
    if (s?.running) return true
    await new Promise((r) => setTimeout(r, 2000))
  }
  toast.error('O Foundry demorou para responder. Confira a janela dele.')
  return false
}

/**
 * "O Foundry não está aberto neste computador": pick a world and start it.
 * Shown in the middle of the mesa and in the lobby to whoever hosts Foundry.
 */
export function StartFoundry({
  channelId,
  address,
  status,
  onStarted,
  compact = false,
}: {
  channelId: string
  address: FoundryAddress
  status: FoundryLocalStatus
  onStarted: () => void
  compact?: boolean
}) {
  const [world, setWorld] = useState<string | null>(
    () => savedWorld(channelId) ?? status.worlds[0]?.id ?? null,
  )
  const chosen = status.worlds.some((w) => w.id === world) ? world : (status.worlds[0]?.id ?? null)
  const [busy, setBusy] = useState(false)
  const done = useRef(onStarted)
  useEffect(() => {
    done.current = onStarted
  }, [onStarted])
  const start = async () => {
    setBusy(true)
    const ok = await startLocalFoundry(channelId, address.url, chosen)
    setBusy(false)
    if (ok) done.current()
  }
  return (
    <div
      className={cn(
        'flex flex-col items-center gap-3 text-center',
        compact && 'items-start text-left',
      )}
    >
      {!compact && (
        <>
          <p className="font-semibold">O Foundry não está aberto neste computador.</p>
          <p className="text-muted max-w-md text-sm">
            O endereço da mesa ({address.label}) é deste computador. O Share abre o Foundry já no
            mundo da sessão; os jogadores entram assim que ele responder.
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {status.worlds.length > 0 && (
          <div className="w-56">
            <Select
              aria-label="Mundo do Foundry"
              value={chosen ?? undefined}
              onValueChange={setWorld}
              options={status.worlds.map((w) => ({ value: w.id, label: w.title }))}
            />
          </div>
        )}
        <Button variant="primary" disabled={busy} onClick={() => void start()}>
          {busy ? <Loader2 className="animate-spin" /> : <Play />}
          {busy ? 'Abrindo o Foundry…' : 'Abrir o Foundry'}
        </Button>
      </div>
    </div>
  )
}
