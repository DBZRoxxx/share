import { formatInviteCode, type InvitePreview } from '@share/shared/portal'
import { ArrowLeft, Hourglass, Loader2, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { PortalIcon } from '@/components/portal-icon'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { portalApi } from '@/lib/portal-api'
import { NameAvatar } from '@/room/media-tile'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

const REFUSED: Partial<Record<InvitePreview['state'], string>> = {
  expired: 'Este convite expirou. Peça um novo para quem te chamou.',
  exhausted: 'Este convite já foi usado o máximo de vezes. Peça um novo.',
  revoked: 'Este convite foi cancelado. Peça um novo.',
}

/** An invite opened from a link or a pasted code: what the Portal is, then joining it. */
export function InviteScreen({ code }: { code: string }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    portalApi
      .previewInvite(code)
      .then((p) => !cancelled && setPreview(p))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [code])

  const accept = async () => {
    setBusy(true)
    try {
      const res = await portalApi.acceptInvite(code)
      if (res.pending) {
        setPreview((p) => (p ? { ...p, state: 'pending' } : p))
        await usePortals.getState().load()
        toast('Pedido enviado. Um admin precisa aceitar você.')
      } else {
        await usePortals.getState().refreshPortal(res.portalId)
        useNav.getState().openPortal(res.portalId)
        toast.success(`Bem-vindo a ${preview?.portal.name ?? 'o Portal'}!`)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para entrar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <button
          type="button"
          onClick={() => useNav.getState().goPortals()}
          className="no-drag text-muted hover:bg-surface-2 hover:text-fg flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium"
        >
          <ArrowLeft className="size-3.5" /> Portais
        </button>
      </TitleBar>
      <main className="flex flex-1 items-center justify-center p-8">
        <div className="border-border bg-surface w-full max-w-md rounded-3xl border p-8 text-center shadow-2xl shadow-black/40">
          {!preview && !error ? (
            <Loader2 className="text-accent mx-auto size-8 animate-spin" />
          ) : error ? (
            <>
              <h1 className="font-display text-xl font-bold">Convite não encontrado</h1>
              <p className="text-muted mt-2 text-sm">{error}</p>
              <Button className="mt-6" onClick={() => useNav.getState().goPortals()}>
                Voltar aos Portais
              </Button>
            </>
          ) : (
            preview && (
              <>
                <p className="text-muted text-xs font-semibold tracking-widest uppercase">
                  Convite para Portal
                </p>
                <PortalIcon
                  name={preview.portal.name}
                  iconUrl={preview.portal.iconUrl}
                  hue={preview.portal.iconHue}
                  size="xl"
                  className="mx-auto mt-5"
                />
                <h1 className="font-display mt-4 text-2xl font-bold break-words">
                  {preview.portal.name}
                </h1>
                {preview.inviter && (
                  <p className="text-muted mt-2 flex items-center justify-center gap-2 text-sm">
                    <NameAvatar
                      seed={preview.inviter.nickname}
                      name={preview.inviter.nickname}
                      size="xs"
                      src={preview.inviter.avatarUrl}
                    />
                    <strong className="text-fg">{preview.inviter.nickname}</strong> te chamou
                  </p>
                )}
                {preview.portal.description && (
                  <p className="text-muted mt-3 text-sm">{preview.portal.description}</p>
                )}
                <p className="text-muted mt-3 flex items-center justify-center gap-1.5 text-xs">
                  <Users className="size-3.5" /> {preview.portal.memberCount}{' '}
                  {preview.portal.memberCount === 1 ? 'membro' : 'membros'} · código{' '}
                  <span className="text-fg font-mono">{formatInviteCode(preview.code)}</span>
                </p>

                <div className="mt-6">
                  {preview.state === 'ok' ? (
                    <>
                      <Button
                        variant="primary"
                        size="lg"
                        className="w-full"
                        disabled={busy}
                        onClick={() => void accept()}
                      >
                        {busy && <Loader2 className="animate-spin" />}
                        {preview.portal.joinMode === 'approval'
                          ? 'Pedir para entrar'
                          : 'Entrar no Portal'}
                      </Button>
                      {preview.portal.joinMode === 'approval' && (
                        <p className="text-muted mt-2 text-xs">
                          Um admin aceita cada pessoa antes de ela entrar.
                        </p>
                      )}
                    </>
                  ) : preview.state === 'member' ? (
                    <Button
                      variant="primary"
                      size="lg"
                      className="w-full"
                      onClick={() => useNav.getState().openPortal(preview.portal.id)}
                    >
                      Você já está aqui — abrir o Portal
                    </Button>
                  ) : preview.state === 'pending' ? (
                    <p className="text-muted flex items-center justify-center gap-2 text-sm">
                      <Hourglass className="size-4" /> Pedido enviado. Assim que um admin aceitar, o
                      Portal aparece em Meus Portais.
                    </p>
                  ) : (
                    <p className="text-danger text-sm font-medium">{REFUSED[preview.state]}</p>
                  )}
                </div>
              </>
            )
          )}
        </div>
      </main>
    </div>
  )
}
