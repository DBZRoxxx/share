import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { PortalRail } from '@/components/portal-rail'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

/**
 * Where the signed-in app starts: straight into a Portal (the one of the
 * call, else the last one open, else the first), or the "Novo Portal" form
 * when the user is in none yet. Only the loading and an error show here.
 */
export function HomeScreen() {
  const status = usePortals((s) => s.status)
  const error = usePortals((s) => s.error)
  const portals = usePortals((s) => s.portals)

  useEffect(() => {
    if (status !== 'ready') return
    const nav = useNav.getState()
    if (!portals.length) {
      nav.goNewPortal()
      return
    }
    const ids = new Set(portals.map((p) => p.id))
    const inCall = useCall.getState().target?.portalId
    const id =
      inCall && ids.has(inCall)
        ? inCall
        : nav.lastPortal && ids.has(nav.lastPortal)
          ? nav.lastPortal
          : portals[0]!.id
    nav.openPortal(id)
  }, [status, portals])

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <PortalRail />
        <main className="flex flex-1 items-center justify-center p-8">
          {status === 'error' ? (
            <div className="border-border bg-surface max-w-md rounded-2xl border p-6 text-sm">
              <p className="font-medium">Não deu para carregar seus Portais.</p>
              <p className="text-muted mt-1">{error}</p>
              <Button className="mt-4" size="sm" onClick={() => void usePortals.getState().load()}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <div className="text-muted flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Carregando seus Portais…
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
