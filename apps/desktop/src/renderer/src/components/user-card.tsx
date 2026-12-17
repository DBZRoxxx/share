import { activityLabel, type UserCard } from '@share/shared/social'
import { Ban, Check, Loader2, MessageCircle, UserMinus, UserPlus } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { STATUS_LABEL, StatusDot } from '@/components/account-ui'
import { PortalIcon } from '@/components/portal-icon'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { socialApi } from '@/lib/social-api'
import { cn, hueFor } from '@/lib/utils'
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

/** Someone's card, kept fresh, and what can be done with them from it. */
function useProfileCard(userId: string) {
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
  return { card, busy, setBusy, act }
}

function CardBody({ userId, onClose }: { userId: string; onClose: () => void }) {
  const { card, busy, setBusy, act } = useProfileCard(userId)

  if (!card) {
    return (
      <div className="flex justify-center px-6 pb-8">
        <Loader2 className="text-accent size-6 animate-spin" />
      </div>
    )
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

      <MutualPortals card={card} onOpen={onClose} />

      <div className="flex flex-wrap gap-2">
        {card.canWhisper && (
          <Button variant="primary" disabled={busy} onClick={() => void whisper()}>
            <MessageCircle /> Sussurrar
          </Button>
        )}
        <FriendActions card={card} busy={busy} act={act} />
      </div>
    </div>
  )
}

export function MutualPortals({ card, onOpen }: { card: UserCard; onOpen?: () => void }) {
  if (!card.mutualPortals.length) return null
  return (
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
              onOpen?.()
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
  )
}

/** Add, accept, cancel, remove, block or unblock, depending on where the two stand. */
function FriendActions({
  card,
  busy,
  act,
}: {
  card: UserCard
  busy: boolean
  act: (fn: () => Promise<unknown>, done?: string) => Promise<void>
}) {
  return (
    <>
      {card.friend === 'none' && (
        <Button
          disabled={busy}
          onClick={() => void act(() => socialApi.ask(card.nickname), 'Pedido enviado.')}
        >
          <UserPlus /> Adicionar amigo
        </Button>
      )}
      {card.friend === 'incoming' && (
        <Button
          disabled={busy}
          onClick={() => void act(() => socialApi.accept(card.id), 'Agora vocês são amigos.')}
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
            if (window.confirm(`Deixar de ser amigo de ${card.nickname}?`)) {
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
                  `Bloquear ${card.nickname}? Vocês deixam de ser amigos e não trocam mais Sussurros.`,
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
    </>
  )
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * Someone's public profile, like Discord: a banner in their color with the
 * photo over it, name, status, bio and since when. `children` go below
 * (Portais in common, actions…). `compact` is the hover card's size.
 */
export function ProfileSummary({
  userId,
  card,
  compact,
  children,
}: {
  userId: string
  card: UserCard | null
  compact?: boolean
  children?: ReactNode
}) {
  const since = useFriends((s) => s.friends.find((f) => f.id === userId)?.since ?? null)
  const hue = hueFor(userId)
  const activity = card && activityLabel(card.presence.activity)
  const friendsSince = since && card?.friend === 'friends' ? since : null

  return (
    <>
      <div
        className={cn('shrink-0', compact ? 'h-16' : 'h-24')}
        style={{
          background: `linear-gradient(135deg, hsl(${hue} 55% 38%), hsl(${(hue + 40) % 360} 50% 22%))`,
        }}
      />
      {!card ? (
        <div className="flex justify-center p-8">
          <Loader2 className="text-accent size-6 animate-spin" />
        </div>
      ) : (
        <div className={cn('flex flex-col', compact ? 'gap-3 px-4 pb-4' : 'gap-4 px-4 pb-5')}>
          <span
            className={cn(
              'ring-surface relative w-fit rounded-full ring-[6px]',
              compact ? '-mt-10' : '-mt-12',
            )}
          >
            <NameAvatar
              seed={card.id}
              name={card.nickname}
              size={compact ? 'md' : 'lg'}
              src={card.avatarUrl}
            />
            <span className={cn('absolute', compact ? 'right-0 bottom-0' : 'right-1 bottom-1')}>
              <StatusDot
                status={card.presence.status}
                className={compact ? 'size-4.5 border-[3px]' : 'size-5 border-4'}
              />
            </span>
          </span>

          <div className="min-w-0">
            <p className={cn('font-display truncate font-bold', compact ? 'text-lg' : 'text-xl')}>
              {card.nickname}
            </p>
            <p className="text-muted text-sm">
              {STATUS_LABEL[card.presence.status]}
              {activity && ` · ${activity}`}
            </p>
            {card.statusMessage && (
              <p className="bg-surface-2 mt-2 rounded-xl px-3 py-2 text-sm">{card.statusMessage}</p>
            )}
          </div>

          {(card.bio || card.memberSince || friendsSince) && (
            <div className="bg-surface-2 flex flex-col gap-3 rounded-xl p-3">
              {card.bio && (
                <Fact label="Sobre mim">
                  <p className={cn('text-sm whitespace-pre-wrap', compact && 'line-clamp-6')}>
                    {card.bio}
                  </p>
                </Fact>
              )}
              {card.memberSince && (
                <Fact label="Membro desde">
                  <p className="text-sm">{longDate(card.memberSince)}</p>
                </Fact>
              )}
              {friendsSince && (
                <Fact label="Amigos desde">
                  <p className="text-sm">{longDate(friendsSince)}</p>
                </Fact>
              )}
            </div>
          )}

          {children}
        </div>
      )}
    </>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-muted mb-1 text-xs font-semibold tracking-widest uppercase">{label}</p>
      {children}
    </div>
  )
}

/**
 * Someone's public profile as the third column of a Sussurro, like Discord:
 * their profile, Portais in common and what you can do with them.
 */
export function ProfilePanel({ userId }: { userId: string }) {
  const { card, busy, act } = useProfileCard(userId)
  return (
    <aside
      aria-label="Perfil"
      className="border-border bg-surface flex w-80 shrink-0 flex-col overflow-y-auto border-l"
    >
      <ProfileSummary userId={userId} card={card}>
        {card && (
          <>
            <MutualPortals card={card} />
            <div className="flex flex-wrap gap-2">
              <FriendActions card={card} busy={busy} act={act} />
            </div>
          </>
        )}
      </ProfileSummary>
    </aside>
  )
}
