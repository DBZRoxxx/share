import { parseInviteInput } from '@share/shared/portal'
import { Hourglass, Loader2, Plus, Radio, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { HomeTabs } from '@/components/home-tabs'
import { PortalIcon } from '@/components/portal-icon'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'
import { useNav } from '@/stores/nav'
import { portalHasUnread, usePortals } from '@/stores/portals'

/** Home of the signed-in app: the Portais the user is in, joining one, creating one. */
export function PortalsScreen() {
  const status = usePortals((s) => s.status)
  const error = usePortals((s) => s.error)
  const portals = usePortals((s) => s.portals)
  const pending = usePortals((s) => s.pending)
  const voice = usePortals((s) => s.voice)
  const openPortal = useNav((s) => s.openPortal)
  const goNewPortal = useNav((s) => s.goNewPortal)

  const liveCount = (channelIds: string[]) =>
    channelIds.reduce((n, id) => n + (voice[id]?.length ?? 0), 0)
  const live = portals.filter((p) => liveCount(p.channels.map((c) => c.id)) > 0).length

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <HomeTabs current="portals" />
      </TitleBar>
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-8 py-10">
          <header className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h1 className="font-display text-3xl font-bold">Seus Portais</h1>
              <p className="text-muted mt-1 text-sm">
                {portals.length === 0
                  ? 'Um Portal é o lugar do seu grupo: texto, voz e, quando quiserem, mesas.'
                  : `${portals.length} ${portals.length === 1 ? 'Portal' : 'Portais'}${
                      live ? ` · ${live} com gente na voz agora` : ''
                    }`}
              </p>
            </div>
            <JoinByInvite />
          </header>

          {status === 'loading' || status === 'idle' ? (
            <div className="text-muted flex items-center gap-2 text-sm">
              <Loader2 className="size-4 animate-spin" /> Carregando seus Portais…
            </div>
          ) : status === 'error' ? (
            <div className="border-border bg-surface rounded-2xl border p-6 text-sm">
              <p className="font-medium">Não deu para carregar seus Portais.</p>
              <p className="text-muted mt-1">{error}</p>
              <Button className="mt-4" size="sm" onClick={() => void usePortals.getState().load()}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <section
              aria-label="Portais"
              className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4"
            >
              {portals.map((p) => {
                const inVoice = liveCount(p.channels.map((c) => c.id))
                const unread = portalHasUnread(p)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPortal(p.id)}
                    className="group border-border bg-surface hover:border-accent/60 hover:bg-surface-2 focus-visible:ring-accent relative flex flex-col gap-4 rounded-2xl border p-5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <div className="flex items-center gap-3">
                      <PortalIcon name={p.name} iconUrl={p.iconUrl} hue={p.iconHue} size="lg" />
                      <div className="min-w-0 flex-1">
                        <p className="font-display truncate text-base font-bold">{p.name}</p>
                        <p className="text-muted flex items-center gap-1 text-xs">
                          <Users className="size-3.5" /> {p.memberCount}{' '}
                          {p.memberCount === 1 ? 'membro' : 'membros'}
                          {p.role === 'admin' && (
                            <span className="bg-accent/15 text-accent ml-1.5 rounded px-1.5 py-px text-[10px] font-semibold tracking-wide">
                              ADMIN
                            </span>
                          )}
                        </p>
                      </div>
                      {unread && (
                        <span
                          className="bg-accent size-2.5 shrink-0 rounded-full"
                          aria-label="Mensagens novas"
                        />
                      )}
                    </div>
                    {p.description && (
                      <p className="text-muted line-clamp-2 text-sm">{p.description}</p>
                    )}
                    <div className="text-muted mt-auto flex items-center gap-3 text-xs">
                      <span>{p.channels.filter((c) => c.kind === 'text').length} textos</span>
                      <span>{p.channels.filter((c) => c.kind === 'voice').length} vozes</span>
                      {inVoice > 0 && (
                        <span className="text-success ml-auto flex items-center gap-1 font-medium">
                          <Radio className="size-3.5" /> {inVoice} na voz
                        </span>
                      )}
                    </div>
                  </button>
                )
              })}
              <button
                type="button"
                onClick={goNewPortal}
                className="border-border text-muted hover:border-accent hover:text-fg focus-visible:ring-accent flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <Plus className="size-6" />
                <span className="font-display text-base font-bold">Abrir um novo Portal</span>
                <span className="text-xs">Nome, ícone e canais para começar.</span>
              </button>
            </section>
          )}

          {pending.length > 0 && (
            <section aria-label="Aguardando aprovação" className="flex flex-col gap-3">
              <h2 className="text-muted text-xs font-semibold tracking-widest uppercase">
                Aguardando aprovação
              </h2>
              <div className="flex flex-wrap gap-3">
                {pending.map((p) => (
                  <div
                    key={p.id}
                    className="border-border bg-surface flex items-center gap-3 rounded-xl border px-3 py-2"
                  >
                    <PortalIcon name={p.name} iconUrl={p.iconUrl} hue={p.iconHue} size="sm" />
                    <span className="text-sm font-medium">{p.name}</span>
                    <Hourglass className="text-muted size-4" aria-label="Esperando um admin" />
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  )
}

function JoinByInvite() {
  const [value, setValue] = useState('')
  const openInvite = useNav((s) => s.openInvite)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = parseInviteInput(value)
    if (!code) {
      toast.error('Isso não parece um convite. Cole o link ou o código de 8 letras.')
      return
    }
    setValue('')
    openInvite(code)
  }
  return (
    <form onSubmit={submit} className="flex w-full max-w-md items-center gap-2">
      <Input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Link ou código de convite"
        aria-label="Link ou código de convite"
      />
      <Button type="submit" disabled={!value.trim()}>
        Entrar
      </Button>
      <Button type="button" variant="primary" onClick={() => useNav.getState().goNewPortal()}>
        <Plus /> Criar Portal
      </Button>
    </form>
  )
}
