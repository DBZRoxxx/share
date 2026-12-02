import { has, P } from '@share/shared/permissions'
import {
  formatInviteCode,
  INVITE_EXPIRY_OPTIONS,
  INVITE_USES_OPTIONS,
  portalInviteUrl,
  type InviteCreate,
  type PortalInvite,
  type PortalSummary,
} from '@share/shared/portal'
import { Check, Copy, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Select } from '@/components/ui/primitives'
import { WEB_URL } from '@/lib/config'
import { portalApi } from '@/lib/portal-api'
import { usePortalUi } from './portal-ui'

const EXPIRY_LABEL: Record<string, string> = {
  '30': '30 minutos',
  '60': '1 hora',
  '1440': '1 dia',
  '10080': '7 dias',
  null: 'Nunca',
}
const USES_LABEL: Record<string, string> = {
  '1': '1 uso',
  '5': '5 usos',
  '10': '10 usos',
  '25': '25 usos',
  null: 'Sem limite',
}

const linkFor = (code: string) =>
  WEB_URL ? portalInviteUrl(WEB_URL, code) : formatInviteCode(code)

/** "Convidar para …": a link to share, how long it lasts, and the invites still active. */
export function InviteDialog({ portal }: { portal: PortalSummary }) {
  const open = usePortalUi((s) => s.inviteOpen)
  const [invites, setInvites] = useState<PortalInvite[] | null>(null)
  const [current, setCurrent] = useState<PortalInvite | null>(null)
  const [expires, setExpires] = useState<string>('10080')
  const [uses, setUses] = useState<string>('null')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const seesAll = has(portal.permissions, P.MANAGE_INVITES)

  const create = useCallback(
    async (settings: InviteCreate) => {
      setBusy(true)
      try {
        const invite = await portalApi.createInvite(portal.id, settings)
        setCurrent(invite)
        setInvites((list) => [invite, ...(list ?? [])])
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Não deu para criar o convite.')
      } finally {
        setBusy(false)
      }
    },
    [portal.id],
  )

  // Opening shows the newest invite, creating one when there is none.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    void (async () => {
      try {
        const { invites } = await portalApi.invites(portal.id)
        if (cancelled) return
        setInvites(invites)
        if (invites[0]) setCurrent(invites[0])
        else await create({})
      } catch (error) {
        if (!cancelled)
          toast.error(error instanceof Error ? error.message : 'Erro ao carregar convites.')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, portal.id, create])

  const close = () => {
    usePortalUi.getState().set({ inviteOpen: false })
    setInvites(null)
    setCurrent(null)
    setCopied(false)
  }

  const copy = async () => {
    if (!current) return
    await navigator.clipboard.writeText(linkFor(current.code))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const revoke = async (invite: PortalInvite) => {
    try {
      await portalApi.revokeInvite(portal.id, invite.code)
      setInvites((list) => list?.filter((i) => i.code !== invite.code) ?? null)
      if (current?.code === invite.code) setCurrent(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para revogar.')
    }
  }

  const parse = (v: string) => (v === 'null' ? null : Number(v))

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        title={`Convidar para ${portal.name}`}
        description="Quem aceitar entra no Portal: texto e voz."
        className="w-[min(560px,calc(100vw-2rem))]"
      >
        <div className="flex flex-col gap-5 overflow-y-auto px-6 pb-6">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Link do convite</span>
            <div className="border-border bg-surface-2 flex items-center gap-2 rounded-xl border p-1.5 pl-3">
              <span className="min-w-0 flex-1 truncate font-mono text-sm">
                {current ? linkFor(current.code) : busy ? 'Gerando…' : '—'}
              </span>
              <Button size="sm" variant="primary" onClick={() => void copy()} disabled={!current}>
                {copied ? <Check /> : <Copy />} {copied ? 'Copiado' : 'Copiar'}
              </Button>
            </div>
            {current && (
              <p className="text-muted text-xs">
                Também funciona só o código{' '}
                <strong className="text-fg font-mono">{formatInviteCode(current.code)}</strong>, em
                Meus Portais. {describeInvite(current)}
              </p>
            )}
          </div>

          <div className="border-border flex flex-col gap-3 rounded-xl border p-4">
            <span className="text-sm font-medium">Configurar um novo link</span>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-muted">Expira depois de</span>
                <Select
                  value={expires}
                  onValueChange={setExpires}
                  options={INVITE_EXPIRY_OPTIONS.map((v) => ({
                    value: String(v),
                    label: EXPIRY_LABEL[String(v)]!,
                  }))}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs">
                <span className="text-muted">Máximo de usos</span>
                <Select
                  value={uses}
                  onValueChange={setUses}
                  options={INVITE_USES_OPTIONS.map((v) => ({
                    value: String(v),
                    label: USES_LABEL[String(v)]!,
                  }))}
                />
              </label>
            </div>
            <Button
              size="sm"
              className="self-start"
              disabled={busy}
              onClick={() =>
                void create({
                  expiresInMinutes: parse(expires) as InviteCreate['expiresInMinutes'],
                  maxUses: parse(uses) as InviteCreate['maxUses'],
                })
              }
            >
              {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Gerar novo link
            </Button>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">
              Convites ativos{' '}
              <span className="text-muted text-xs font-normal">
                {seesAll ? '· todos os do Portal' : '· os que você criou'}
              </span>
            </span>
            {invites === null ? (
              <p className="text-muted text-xs">Carregando…</p>
            ) : invites.length === 0 ? (
              <p className="text-muted text-xs">Nenhum convite ativo.</p>
            ) : (
              <ul className="border-border divide-border divide-y rounded-xl border">
                {invites.map((i) => (
                  <li key={i.code} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="font-mono">{formatInviteCode(i.code)}</span>
                    <span className="text-muted min-w-0 flex-1 truncate text-xs">
                      {i.createdBy?.nickname ?? 'Alguém'} · {describeInvite(i)}
                    </span>
                    <button
                      type="button"
                      aria-label={`Revogar ${formatInviteCode(i.code)}`}
                      onClick={() => void revoke(i)}
                      className="text-muted hover:text-danger rounded p-1"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function describeInvite(invite: PortalInvite): string {
  const uses =
    invite.maxUses === null
      ? `${invite.uses} ${invite.uses === 1 ? 'uso' : 'usos'}`
      : `${invite.uses}/${invite.maxUses} usos`
  const expires = invite.expiresAt
    ? `expira ${until(new Date(invite.expiresAt).getTime())}`
    : 'não expira'
  return `${uses} · ${expires}`
}

/** "em 6 dias", "em 40 min": how long until a moment in the future. */
function until(timestamp: number, now = Date.now()): string {
  const min = Math.round((timestamp - now) / 60_000)
  if (min <= 0) return 'agora'
  if (min < 60) return `em ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `em ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'amanhã' : `em ${d} dias`
}
