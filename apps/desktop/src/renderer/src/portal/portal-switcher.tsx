import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { PortalIcon } from '@/components/portal-icon'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { ChannelIcon } from './channel-icon'
import { usePortalUi } from './portal-ui'

interface Hit {
  key: string
  portalId: string
  channelId: string | null
  label: string
  sub: string
  kind: 'portal' | 'text' | 'voice' | 'table'
  private?: boolean
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Ctrl+K: jump to any Portal or channel by typing part of its name. */
export function PortalSwitcher() {
  const open = usePortalUi((s) => s.switcherOpen)
  const signedIn = useAuth((s) => s.status === 'ready')
  const portals = usePortals((s) => s.portals)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (!signedIn) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        usePortalUi.getState().set({ switcherOpen: !usePortalUi.getState().switcherOpen })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [signedIn])

  const hits = useMemo<Hit[]>(() => {
    const q = fold(query.trim())
    const all: Hit[] = []
    for (const p of portals) {
      all.push({
        key: p.id,
        portalId: p.id,
        channelId: null,
        label: p.name,
        sub: 'Portal',
        kind: 'portal',
      })
      for (const c of p.channels) {
        all.push({
          key: c.id,
          portalId: p.id,
          channelId: c.id,
          label: c.name,
          private: c.private,
          sub: p.name,
          kind: c.kind,
        })
      }
    }
    if (!q) return all.filter((h) => h.kind === 'portal')
    return all.filter((h) => fold(h.label).includes(q) || fold(h.sub).includes(q)).slice(0, 30)
  }, [portals, query])

  const close = () => {
    usePortalUi.getState().set({ switcherOpen: false })
    setQuery('')
    setIndex(0)
  }
  const go = (hit: Hit | undefined) => {
    if (!hit) return
    close()
    useNav.getState().openPortal(hit.portalId, hit.channelId)
  }

  const selected = Math.min(index, Math.max(0, hits.length - 1))

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title="Ir para…"
        className="top-24 w-[min(520px,calc(100vw-2rem))] translate-y-0"
      >
        <div className="px-4 pb-4">
          <div className="border-border bg-surface-2 focus-within:border-accent flex items-center gap-2 rounded-xl border px-3">
            <Search className="text-muted size-4" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setIndex(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, hits.length - 1))
                else if (e.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
                else if (e.key === 'Enter') go(hits[selected])
                else return
                e.preventDefault()
              }}
              placeholder="Portal ou canal"
              aria-label="Buscar Portal ou canal"
              className="h-10 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          <ul
            ref={list}
            className="mt-2 flex max-h-80 flex-col gap-px overflow-y-auto"
            role="listbox"
          >
            {hits.length === 0 && (
              <li className="text-muted px-3 py-4 text-center text-sm">Nada encontrado.</li>
            )}
            {hits.map((hit, i) => {
              const portal = portals.find((p) => p.id === hit.portalId)
              return (
                <li key={hit.key} role="option" aria-selected={i === selected}>
                  <button
                    type="button"
                    onMouseMove={() => setIndex(i)}
                    onClick={() => go(hit)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm',
                      i === selected ? 'bg-surface-3' : 'hover:bg-surface-2',
                    )}
                  >
                    {hit.kind === 'portal' && portal ? (
                      <PortalIcon
                        name={portal.name}
                        iconUrl={portal.iconUrl}
                        hue={portal.iconHue}
                        size="sm"
                      />
                    ) : (
                      hit.kind !== 'portal' && (
                        <ChannelIcon
                          channel={{ kind: hit.kind, private: hit.private }}
                          className="text-muted"
                        />
                      )
                    )}
                    <span className="min-w-0 flex-1 truncate font-medium">{hit.label}</span>
                    <span className="text-muted truncate text-xs">{hit.sub}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
