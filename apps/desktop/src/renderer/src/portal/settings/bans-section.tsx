import type { PortalBan, PortalSummary } from '@share/shared/portal'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { portalApi } from '@/lib/portal-api'
import { NameAvatar } from '@/room/media-tile'

/** Banidos: who cannot come back to the Portal, and lifting it. */
export function BansSection({ portal }: { portal: PortalSummary }) {
  const [bans, setBans] = useState<PortalBan[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    portalApi
      .bans(portal.id)
      .then((res) => live && setBans(res.bans))
      .catch((e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : 'Não deu para carregar.')
      })
    return () => {
      live = false
    }
  }, [portal.id])

  const unban = async (ban: PortalBan) => {
    setBusy(ban.userId)
    try {
      await portalApi.unban(portal.id, ban.userId)
      setBans((list) => list?.filter((b) => b.userId !== ban.userId) ?? null)
      toast(`${ban.nickname} pode voltar com um convite.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu certo.')
    } finally {
      setBusy(null)
    }
  }

  if (error) return <p className="text-danger text-sm">{error}</p>
  if (!bans) return <p className="text-muted text-sm">Carregando…</p>
  if (!bans.length) return <p className="text-muted text-sm">Ninguém foi banido deste Portal.</p>
  return (
    <div className="flex flex-col gap-2">
      {bans.map((b) => (
        <div
          key={b.userId}
          className="border-border flex items-center gap-3 rounded-xl border px-3 py-2"
        >
          <NameAvatar seed={b.userId} name={b.nickname} size="sm" src={b.avatarUrl} />
          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{b.nickname}</span>
            <span className="text-muted block truncate text-xs">
              {new Date(b.createdAt).toLocaleDateString('pt-BR')}
              {b.bannedBy && ` · por ${b.bannedBy}`}
            </span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy === b.userId}
            onClick={() => void unban(b)}
          >
            Desbanir
          </Button>
        </div>
      ))}
    </div>
  )
}
