import { activityLabel, type UserCard } from '@share/shared/social'
import { Ban, Check, Loader2, MessageCircle, UserMinus, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { STATUS_LABEL, StatusDot } from '@/components/account-ui'
import { PortalIcon } from '@/components/portal-icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { socialApi } from '@/lib/social-api'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useFriends } from '@/stores/friends'
import { useNav } from '@/stores/nav'

/** Which profile card is open (anywhere in the app). */
export const useUserCard = create<{ userId: string | null }>()(() => ({ userId: null }))
export const openUserCard = (userId: string) => {
  if (userId === useAuth.getState().profile?.id) return
  useUserCard.setState({ userId })
}

/** Someone's profile: photo, bio, status, Portais in common, and what you can do with them. */
export function UserCardDialog() {
  const userId = useUserCard((s) => s.userId)
  const close = () => useUserCard.setState({ userId: null })
  return (
    <Dialog open={!!userId} onOpenChange={(o) => !o && close()}>
      {userId && (
        <DialogContent title="Perfil" className="w-[min(400px,calc(100vw-2rem))]">
          <CardBody key={userId} userId={userId} onClose={close} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function CardBody({ userId, onClose }: { userId: string; onClose: () => void }) {
  const cached = useFriends((s) => s.cards[userId])
  const [card, setCard] = useState<UserCard | null>(cached ?? null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void useFriends
      .getState()
      .loadCard(userId)
      .then((c) => !cancelled && c && setCard(c))
    return () => {
      cancelled = true
    }
  }, [userId])

  if (!card) {
    return (
      <div className="flex justify-center px-6 pb-8">
        <Loader2 className="text-accent size-6 animate-spin" />
      </div>
    )
  }

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      await useFriends.getState().load()
      const fresh = await useFriends.getState().loadCard(userId)
      if (fresh) setCard(fresh)
      if (done) toast.success(done)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu certo.')
    } finally {
      setBusy(false)
    }
  }

  const whisper = async () => {
    setBusy(true)
    try {
      await useFriends.getState().openThread(userId)
      onClose()
      useNav.getState().openFriends(userId)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para abrir o Sussurro.')
      setBusy(false)
    }
  }

  const activity = activityLabel(card.presence.activity)

  return (
    <div className="flex flex-col gap-4 px-6 pb-6">
      <div className="flex items-center gap-4">
        <span className="relative">
          <NameAvatar seed={card.id} name={card.nickname} size="md" src={card.avatarUrl} />
          <span className="absolute right-0 bottom-0">
            <StatusDot status={card.presence.status} className="size-4" />
          </span>
        </span>
        <div className="min-w-0">
          <p className="font-display truncate text-xl font-bold">{card.nickname}</p>
          <p className="text-muted text-sm">
            {STATUS_LABEL[card.presence.status]}
            {activity && ` · ${activity}`}
          </p>
          {card.statusMessage && (
            <p className="text-muted mt-0.5 text-xs italic">{card.statusMessage}</p>
          )}
        </div>
      </div>

      {card.bio && <p className="text-sm whitespace-pre-wrap">{card.bio}</p>}

      {card.mutualPortals.length > 0 && (
        <div>
          <p className="text-muted mb-2 text-xs font-semibold tracking-widest uppercase">
            Portais em comum
          </p>
          <div className="flex flex-wrap gap-2">
            {card.mutualPortals.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onClose()
                  useNav.getState().openPortal(p.id)
                }}
                className="border-border hover:bg-surface-2 flex items-center gap-2 rounded-xl border py-1 pr-3 pl-1 text-sm"
              >
                <PortalIcon name={p.name} iconUrl={p.iconUrl} hue={p.iconHue} size="sm" />
                {p.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {card.canWhisper && (
          <Button variant="primary" disabled={busy} onClick={() => void whisper()}>
            <MessageCircle /> Sussurrar
          </Button>
        )}
        {card.friend === 'none' && (
          <Button
            disabled={busy}
            onClick={() => void act(() => socialApi.ask(card.nickname), 'Pedido enviado.')}
          >
            <UserPlus /> Adicionar companheiro
          </Button>
        )}
        {card.friend === 'incoming' && (
          <Button
            disabled={busy}
            onClick={() =>
              void act(() => socialApi.accept(card.id), 'Agora vocês são companheiros.')
            }
          >
            <Check /> Aceitar pedido
          </Button>
        )}
        {card.friend === 'outgoing' && (
          <Button
            disabled={busy}
            variant="ghost"
            onClick={() => void act(() => socialApi.drop(card.id))}
          >
            Cancelar pedido
          </Button>
        )}
        {card.friend === 'friends' && (
          <Button
            disabled={busy}
            variant="ghost"
            onClick={() => {
              if (window.confirm(`Deixar de ser companheiro de ${card.nickname}?`)) {
                void act(() => socialApi.drop(card.id))
              }
            }}
          >
            <UserMinus /> Remover
          </Button>
        )}
        {card.friend === 'blocked' ? (
          <Button
            disabled={busy}
            variant="ghost"
            onClick={() => void act(() => socialApi.unblock(card.id), 'Desbloqueado.')}
          >
            Desbloquear
          </Button>
        ) : (
          card.friend !== 'blocked-by' && (
            <Button
              disabled={busy}
              variant="ghost"
              className="text-danger"
              onClick={() => {
                if (
                  window.confirm(
                    `Bloquear ${card.nickname}? Vocês deixam de ser companheiros e não trocam mais Sussurros.`,
                  )
                ) {
                  void act(() => socialApi.block(card.id), 'Bloqueado.')
                }
              }}
            >
              <Ban /> Bloquear
            </Button>
          )
        )}
      </div>
    </div>
  )
}
