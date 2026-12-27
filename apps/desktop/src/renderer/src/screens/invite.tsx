import type { InvitePreview } from '@share/shared/portal'
import { Hash, Hourglass, Loader2, Lock, Users, Volume2 } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { PortalIcon } from '@/components/portal-icon'
import { PortalRail } from '@/components/portal-rail'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { portalApi } from '@/lib/portal-api'
import { NameAvatar } from '@/room/media-tile'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

const REFUSED: Partial<Record<InvitePreview['state'], string>> = {
  expired: 'Este convite expirou. Peça um novo para quem te chamou.',
  exhausted: 'Este convite já foi usado o máximo de vezes. Peça um novo.',
  banned: 'Você foi banido deste Portal e não pode entrar.',
  revoked: 'Este convite foi cancelado. Peça um novo.',
}

const leave = () => useNav.getState().goPortals()

/**
 * An invite opened from a link: the app opens on the Portal it leads to, and
 * a modal that can't be dismissed asks whether to join. Joining adds the
 * Portal to the account and opens it; refusing adds nothing. Someone already
 * in the Portal goes straight in.
 */
export function InviteScreen({ code }: { code: string }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    portalApi
      .previewInvite(code)
      .then((p) => {
        if (cancelled) return
        if (p.state === 'member') useNav.getState().openPortal(p.portal.id)
        else setPreview(p)
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Convite não encontrado.')
      })
    return () => {
      cancelled = true
    }
  }, [code])

  const accept = async () => {
    if (!preview) return
    setBusy(true)
    try {
      const res = await portalApi.acceptInvite(code)
      if (res.pending) {
        setPreview({ ...preview, state: 'pending' })
        await usePortals.getState().load()
      } else {
        await usePortals.getState().refreshPortal(res.portalId)
        useNav.getState().openPortal(res.portalId)
        toast.success(`Bem-vindo a ${preview.portal.name}!`)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para entrar.')
    } finally {
      setBusy(false)
    }
  }

  const portal = preview?.portal ?? null

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <PortalRail invited={portal} />
        <PortalBackdrop portal={portal} />
      </div>

      <DialogPrimitive.Root open>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="animate-fade-in fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <DialogPrimitive.Content
            onEscapeKeyDown={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            aria-describedby={undefined}
            className="animate-scale-in border-border bg-surface fixed top-1/2 left-1/2 z-50 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-3xl border p-8 text-center shadow-2xl shadow-black/50 outline-none"
          >
            {error ? (
              <>
                <DialogPrimitive.Title className="font-display text-xl font-bold">
                  Convite não encontrado
                </DialogPrimitive.Title>
                <p className="text-muted mt-2 text-sm">{error}</p>
                <Button className="mt-6 w-full" onClick={leave}>
                  Fechar
                </Button>
              </>
            ) : !preview ? (
              <>
                <DialogPrimitive.Title className="sr-only">Abrindo o convite</DialogPrimitive.Title>
                <Loader2 className="text-accent mx-auto size-8 animate-spin" />
              </>
            ) : (
              <>
                <PortalIcon
                  name={preview.portal.name}
                  iconUrl={preview.portal.iconUrl}
                  hue={preview.portal.iconHue}
                  size="xl"
                  className="mx-auto"
                />
                <p className="text-muted mt-5 text-xs font-semibold tracking-widest uppercase">
                  Convite para Portal
                </p>
                <DialogPrimitive.Title className="font-display mt-1 text-2xl font-bold break-words">
                  {preview.state === 'ok'
                    ? `Entrar em ${preview.portal.name}?`
                    : preview.portal.name}
                </DialogPrimitive.Title>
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
                  {preview.portal.memberCount === 1 ? 'membro' : 'membros'}
                </p>

                <div className="mt-6">
                  {preview.state === 'ok' ? (
                    <>
                      <div className="flex gap-2">
                        <Button className="flex-1" disabled={busy} onClick={leave}>
                          Recusar
                        </Button>
                        <Button
                          variant="primary"
                          className="flex-1"
                          disabled={busy}
                          onClick={() => void accept()}
                        >
                          {busy && <Loader2 className="animate-spin" />}
                          {preview.portal.joinMode === 'approval' ? 'Pedir para entrar' : 'Entrar'}
                        </Button>
                      </div>
                      {preview.portal.joinMode === 'approval' && (
                        <p className="text-muted mt-3 text-xs">
                          Um admin aceita cada pessoa antes de ela entrar.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {preview.state === 'pending' ? (
                        <p className="text-muted flex items-center justify-center gap-2 text-sm">
                          <Hourglass className="size-4 shrink-0" /> Pedido enviado. Assim que um
                          admin aceitar, o Portal aparece na barra à esquerda.
                        </p>
                      ) : (
                        <p className="text-danger text-sm font-medium">
                          {REFUSED[preview.state] ?? 'Este convite não vale mais. Peça um novo.'}
                        </p>
                      )}
                      <Button className="mt-6 w-full" onClick={leave}>
                        Fechar
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  )
}

/** The Portal behind the modal: its name and icon, its channels locked until joining. */
function PortalBackdrop({ portal }: { portal: InvitePreview['portal'] | null }) {
  return (
    <>
      <aside
        aria-hidden="true"
        className="border-border bg-surface flex w-72 shrink-0 flex-col border-r"
      >
        <div className="border-border flex items-center gap-2.5 border-b p-3">
          {portal ? (
            <PortalIcon name={portal.name} iconUrl={portal.iconUrl} hue={portal.iconHue} />
          ) : (
            <span className="bg-surface-2 size-10 rounded-full" />
          )}
          <span className="min-w-0 flex-1">
            <span className="font-display block truncate text-sm font-bold">
              {portal?.name ?? ' '}
            </span>
            <span className="text-muted block text-xs">
              {portal
                ? `${portal.memberCount} ${portal.memberCount === 1 ? 'membro' : 'membros'}`
                : ' '}
            </span>
          </span>
          <Lock className="text-muted size-4" />
        </div>
        <div className="flex flex-col gap-4 p-2 pt-3 opacity-60">
          <LockedSection label="Texto">
            <LockedRow icon={<Hash />} width="w-20" />
            <LockedRow icon={<Hash />} width="w-28" />
          </LockedSection>
          <LockedSection label="Voz">
            <LockedRow icon={<Volume2 />} width="w-24" />
          </LockedSection>
        </div>
      </aside>
      <main aria-hidden="true" className="flex min-w-0 flex-1 items-center justify-center">
        {portal && (
          <PortalIcon
            name={portal.name}
            iconUrl={portal.iconUrl}
            hue={portal.iconHue}
            size="xl"
            className="size-40 text-6xl opacity-10"
          />
        )}
      </main>
    </>
  )
}

function LockedSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {label}
      </h2>
      <div className="flex flex-col gap-px">{children}</div>
    </section>
  )
}

function LockedRow({ icon, width }: { icon: ReactNode; width: string }) {
  return (
    <div className="text-muted flex items-center gap-2 px-2 py-1.5 [&_svg]:size-4">
      {icon}
      <span className={`bg-surface-3 h-2.5 rounded-full ${width}`} />
    </div>
  )
}
