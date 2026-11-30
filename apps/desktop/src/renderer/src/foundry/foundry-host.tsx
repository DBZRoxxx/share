import type { FoundryAddress } from '@share/shared/foundry'
import { ExternalLink, Loader2, RotateCw, WifiOff } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { useFoundry } from '@/stores/foundry'
import { useTables } from '@/stores/tables'
import { useFoundryAutoJoin } from './auto-join'
import { canStartHere, StartFoundry, useLocalFoundry } from './local-foundry'

/** Electron's <webview> element (only the methods used here). */
type WebviewElement = HTMLElement & {
  reload: () => void
  loadURL: (url: string) => Promise<void>
  setZoomFactor: (factor: number) => void
  executeJavaScript: (code: string) => Promise<unknown>
  isLoading: () => boolean
  getURL: () => string
}

/** Foundry needs a window of at least 1024 × 768 CSS pixels. */
const FOUNDRY_MIN = { width: 1024, height: 768 }

/**
 * The zoom that gives Foundry at least its minimum size inside a box (it
 * draws smaller instead of complaining); 100% when the box is big enough.
 */
export function foundryZoom(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 1
  // A few pixels of margin so rounding never leaves Foundry just under its minimum.
  const zoom = Math.min(1, (width - 4) / FOUNDRY_MIN.width, (height - 4) / FOUNDRY_MIN.height)
  return Math.max(0.4, Math.floor(zoom * 100) / 100)
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The slot's place on screen, followed every frame while it exists (`box`),
 * and the last place it had (`last`), to keep the page's size while hidden.
 */
function useSlotBox(slot: HTMLElement | null): { box: Box | null; last: Box } {
  const [state, setState] = useState<{ box: Box; key: string }>({
    box: { left: 0, top: 0, width: 1024, height: 768 },
    key: '',
  })
  useLayoutEffect(() => {
    if (!slot) return
    let frame = 0
    const tick = () => {
      const r = slot.getBoundingClientRect()
      const key = `${r.left}|${r.top}|${r.width}|${r.height}`
      setState((s) =>
        s.key === key
          ? s
          : { key, box: { left: r.left, top: r.top, width: r.width, height: r.height } },
      )
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [slot])
  return { box: slot ? state.box : null, last: state.box }
}

/**
 * Foundry VTT for the mesa the user is sitting at, kept alive for the whole
 * call. Each Share account has its own Foundry partition, so logins (Foundry
 * user, The Forge account) are remembered.
 */
export function FoundryHost() {
  const channelId = useCall((s) =>
    s.target?.channelKind === 'table' ? (s.target.channelId ?? null) : null,
  )
  const address = useTables((s) => (channelId ? (s.details[channelId]?.foundry ?? null) : null))
  const myId = useAuth((s) => s.profile?.id ?? null)
  const isMestre = useTables((s) =>
    channelId ? s.details[channelId]?.me?.tag === 'mestre' : false,
  )
  const [generation, setGeneration] = useState(0)
  const rebuilds = useRef<number[]>([])
  if (!channelId || !address || !myId) return null
  /** A page created while the window was covered can stay unpainted: build it again. */
  const rebuild = () => {
    const now = Date.now()
    rebuilds.current = rebuilds.current.filter((t) => now - t < 60_000)
    if (rebuilds.current.length >= 3) return
    rebuilds.current.push(now)
    setGeneration((g) => g + 1)
  }
  return (
    <FoundryFrame
      key={`${channelId}|${address.url}|${generation}`}
      channelId={channelId}
      address={address}
      partition={`persist:foundry-${myId}`}
      loginKey={`${myId}:${channelId}`}
      isMestre={isMestre}
      onStuck={rebuild}
    />
  )
}

function FoundryFrame({
  channelId,
  address,
  partition,
  loginKey,
  isMestre,
  onStuck,
}: {
  channelId: string
  address: FoundryAddress
  partition: string
  /** Where this person's Foundry login for this mesa is kept (this computer). */
  loginKey: string
  isMestre: boolean
  onStuck: () => void
}) {
  const ref = useRef<WebviewElement>(null)
  useFoundryAutoJoin(ref, loginKey, isMestre)
  const slot = useFoundry((s) => s.slot)
  const status = useFoundry((s) => s.status)
  const error = useFoundry((s) => s.error)
  const { box, last } = useSlotBox(slot)
  const [domReady, setDomReady] = useState(false)
  const [noWorld, setNoWorld] = useState(false)
  // Foundry on this computer: offer to start it when it is not answering.
  const local = useLocalFoundry(address)
  const recheck = local.check
  useEffect(() => {
    if (status === 'error') void recheck()
  }, [status, recheck])

  useEffect(() => {
    const view = ref.current
    if (!view) return
    const foundry = useFoundry.getState()
    // A page that already finished loading (the frame re-mounted) is ready, not loading.
    let loading = true
    try {
      loading = view.isLoading()
    } catch {
      // Not attached yet: it is about to load.
    }
    foundry.setStatus(loading ? 'loading' : 'ready')
    const onStart = () => {
      if (useFoundry.getState().status !== 'ready') foundry.setStatus('loading')
    }
    const onStop = () => {
      if (useFoundry.getState().status !== 'error') foundry.setStatus('ready')
    }
    const onFail = (e: Event) => {
      const { errorCode, errorDescription, isMainFrame } = e as Event & {
        errorCode: number
        errorDescription: string
        isMainFrame: boolean
      }
      if (!isMainFrame || errorCode === -3) return
      foundry.setStatus('error', describeError(errorCode, errorDescription))
    }
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-stop-loading', onStop)
    view.addEventListener('did-fail-load', onFail)
    const onReady = () => setDomReady(true)
    view.addEventListener('dom-ready', onReady)
    // Foundry's setup or admin screen means no world is running yet.
    const onNavigate = (e: Event) => {
      const url = (e as Event & { url?: string }).url ?? ''
      setNoWorld(/\/(setup|auth)(\?|$)/.test(new URL(url, address.url).pathname + '?'))
    }
    view.addEventListener('did-navigate', onNavigate)
    foundry.setControls({
      reload: () => {
        foundry.setStatus('loading')
        view.reload()
      },
      home: () => {
        foundry.setStatus('loading')
        void view.loadURL(address.url).catch(() => undefined)
      },
    })
    return () => {
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-stop-loading', onStop)
      view.removeEventListener('did-fail-load', onFail)
      view.removeEventListener('dom-ready', onReady)
      view.removeEventListener('did-navigate', onNavigate)
      foundry.setControls(null)
    }
  }, [address.url])

  // Without a slot the page stays where it was, invisible and behind the app:
  // Chromium stops painting a cross-site frame that leaves the viewport and
  // does not always start again when it comes back.
  const place = box ?? last
  const zoom = foundryZoom(place.width, place.height)
  useEffect(() => {
    // Zoom can only be set once the page exists; Electron keeps it per site.
    if (domReady) ref.current?.setZoomFactor(zoom)
  }, [domReady, zoom])

  // Chromium never paints a page created while the window was covered (it
  // stays "hidden"). When the app has focus and Foundry is on screen but
  // still hidden, start it again.
  const onScreen = !!box
  useEffect(() => {
    if (!domReady || !onScreen) return
    const check = () => {
      if (!document.hasFocus()) return
      void ref.current
        ?.executeJavaScript('document.visibilityState')
        .then((state) => {
          if (state === 'hidden' && document.hasFocus()) onStuck()
        })
        .catch(() => undefined)
    }
    const timer = setTimeout(check, 1500)
    window.addEventListener('focus', check)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', check)
    }
  }, [domReady, onScreen, onStuck])
  return (
    <div
      className={cn(
        'fixed overflow-hidden rounded-xl bg-black',
        box ? 'z-10' : 'pointer-events-none -z-10 opacity-0',
      )}
      style={{ left: place.left, top: place.top, width: place.width, height: place.height }}
      aria-hidden={!box}
      inert={!box}
    >
      <webview
        ref={ref}
        src={address.url}
        partition={partition}
        // React passes it through as the attribute the webview reads.
        allowpopups={'true' as unknown as boolean}
        className="h-full w-full"
      />
      {status === 'loading' && (
        <div className="text-parchment/80 pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-sm">
          <Loader2 className="size-6 animate-spin" />
          Abrindo o Foundry em {address.label}…
        </div>
      )}
      {noWorld && status === 'ready' && (
        <p className="bg-warning/90 text-ink absolute inset-x-0 top-0 px-4 py-1.5 text-center text-xs font-semibold">
          O Foundry está aberto, mas sem mundo iniciado.{' '}
          {local.status?.local
            ? 'Inicie o mundo da sessão na janela do Foundry.'
            : 'O Mestre precisa iniciar o mundo.'}
        </p>
      )}
      {status === 'error' && canStartHere(local.status) && local.status && (
        <div className="bg-bg/95 absolute inset-0 flex flex-col items-center justify-center p-6">
          <StartFoundry
            channelId={channelId}
            address={address}
            status={local.status}
            onStarted={() => useFoundry.getState().controls?.home()}
          />
        </div>
      )}
      {status === 'error' && !canStartHere(local.status) && (
        <div className="bg-bg/95 absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <WifiOff className="text-danger size-7" />
          <p className="font-semibold">Não deu para abrir o Foundry em {address.label}.</p>
          <p className="text-muted max-w-md text-sm">
            {error} Confira se o Mestre está com o Foundry aberto e o mundo iniciado
            {address.host === 'server'
              ? ', e se você está conectado à mesma rede ou VPN (Radmin, Hamachi) que ele.'
              : '.'}
          </p>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => useFoundry.getState().controls?.home()}>
              <RotateCw /> Tentar de novo
            </Button>
            <Button onClick={() => void window.share.app.openExternal(address.url)}>
              <ExternalLink /> Abrir no navegador
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function describeError(code: number, description: string): string {
  if (code === -102 || code === -7 || code === -118) return 'O servidor não respondeu.'
  if (code === -105 || code === -137) return 'O endereço não foi encontrado.'
  if (code === -106) return 'Você está sem internet.'
  if (code <= -200 && code > -300) return 'O certificado do servidor (https) não é válido.'
  return `Erro ${code}${description ? ` (${description})` : ''}.`
}

/** Where the mesa wants Foundry drawn. */
export function FoundrySlot({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    useFoundry.getState().setSlot(el)
    return () => {
      if (useFoundry.getState().slot === el) useFoundry.getState().setSlot(null)
    }
  }, [])
  return <div ref={ref} className={className} />
}
