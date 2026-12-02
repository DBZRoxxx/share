import { formatInviteCode, type PortalInvite, type PortalSummary } from '@share/shared/portal'
import { Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { portalApi } from '@/lib/portal-api'
import { describeInvite } from '../invite-dialog'

/** Convites: every active invite, to revoke. Needs Gerenciar convites. */
export function InvitesSection({ portal }: { portal: PortalSummary }) {
  const [invites, setInvites] = useState<PortalInvite[] | null>(null)

  useEffect(() => {
    let live = true
    portalApi
      .invites(portal.id)
      .then((res) => live && setInvites(res.invites))
      .catch((error: unknown) =>
        toast.error(error instanceof Error ? error.message : 'Erro ao carregar convites.'),
      )
    return () => {
      live = false
    }
  }, [portal.id])

  const revoke = async (invite: PortalInvite) => {
    try {
      await portalApi.revokeInvite(portal.id, invite.code)
      setInvites((list) => list?.filter((i) => i.code !== invite.code) ?? null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para revogar.')
    }
  }

  if (!invites) return <p className="text-muted text-sm">Carregando…</p>
  if (!invites.length) return <p className="text-muted text-sm">Nenhum convite ativo.</p>
  return (
    <ul className="border-border divide-border divide-y rounded-xl border">
      {invites.map((i) => (
        <li key={i.code} className="flex items-center gap-3 px-4 py-3 text-sm">
          <span className="font-mono">{formatInviteCode(i.code)}</span>
          <span className="text-muted min-w-0 flex-1 truncate text-xs">
            {i.createdBy?.nickname ?? 'Alguém'} · {describeInvite(i)}
          </span>
          <button
            type="button"
            aria-label={`Revogar ${formatInviteCode(i.code)}`}
            title="Revogar"
            onClick={() => void revoke(i)}
            className="text-muted hover:text-danger rounded p-1"
          >
            <Trash2 className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  )
}
