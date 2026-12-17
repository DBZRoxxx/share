import { activityLabel, type DmThread, type UserSummary } from '@share/shared/social'
import {
  Ban,
  Check,
  Inbox,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PhoneOff,
  User,
  UserMinus,
  UserPlus,
  UserRound,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { create } from 'zustand'
import { STATUS_LABEL, StatusDot } from '@/components/account-ui'
import { PortalRail } from '@/components/portal-rail'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import {
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { openUserCard, ProfilePanel } from '@/components/user-card'
import { UserHoverCard } from '@/components/user-hover-card'
import { channelApi } from '@/lib/portal-api'
import { socialApi } from '@/lib/social-api'
import { cn } from '@/lib/utils'
import { openChannel } from '@/portal/channel-chat'
import { viewingWhisper } from '@/portal/live'
import { ChatProvider, makeChatActions, type ChatBackend } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { VoicePanel } from '@/call/voice-panel'
import { NameAvatar } from '@/room/media-tile'
import { Stage } from '@/room/stage'
import { callPeer, useOutgoingRing } from '@/social/ring'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import {
  requestKey,
  requestUnseen,
  threadUnread,
  useFriends,
  useRequestCount,
} from '@/stores/friends'
import { useNav } from '@/stores/nav'

/**
 * Amigos and Sussurros, like Discord: on the left "Amigos", "Solicitações"
 * and the Mensagens diretas (amigos and recent Sussurros in one list, last
 * interaction first); in the middle what's chosen.
 */
export function FriendsScreen({ userId, requests }: { userId: string | null; requests: boolean }) {
  return (
    <div className="flex h-full flex-col">
      <TitleBar account={false} />
      <div className="flex min-h-0 flex-1">
        <PortalRail />
        <Sidebar selected={userId} requests={requests} />
        <main className="flex min-w-0 flex-1 flex-col">
          {userId ? <Whisper key={userId} userId={userId} /> : requests ? <Requests /> : <Nobody />}
        </main>
      </div>
    </div>
  )
}

/** One person of Mensagens diretas: an amigo, a Sussurro, or both. */
interface DirectEntry {
  user: UserSummary
  thread: DmThread | null
  /** The last interaction: newest message, or when they became amigos. */
  at: string | null
}

const newest = (a: string | null | undefined, b: string | null | undefined) =>
  !a ? (b ?? null) : !b ? a : a > b ? a : b

/** Amigos and Sussurros (not the requests) in one list, last interaction first. */
function useDirectMessages(): DirectEntry[] {
  const friends = useFriends((s) => s.friends)
  const threads = useFriends((s) => s.threads)
  return useMemo(() => {
    const byUser = new Map<string, DirectEntry>()
    threads.forEach((t) => {
      if (!t.request) byUser.set(t.other.id, { user: t.other, thread: t, at: t.lastAt ?? null })
    })
    for (const f of friends) {
      const entry = byUser.get(f.id)
      if (entry) byUser.set(f.id, { ...entry, user: f, at: newest(entry.at, f.since) })
      else byUser.set(f.id, { user: f, thread: null, at: f.since })
    }
    // Stable: Sussurros keep the server's order when times tie or are unknown.
    return [...byUser.values()].sort((a, b) => {
      if (a.at === b.at) return 0
      if (!a.at) return 1
      if (!b.at) return -1
      return a.at > b.at ? -1 : 1
    })
  }, [friends, threads])
}

function Sidebar({ selected, requests }: { selected: string | null; requests: boolean }) {
  const entries = useDirectMessages()
  const requestCount = useRequestCount()
  const nav = useNav.getState()

  return (
    <aside className="border-border bg-surface flex w-72 shrink-0 flex-col border-r">
      <nav aria-label="Amigos" className="border-border flex flex-col gap-px border-b p-2">
        <NavRow
          label="Adicionar Amigo"
          active={!selected && !requests}
          onClick={() => nav.openFriends()}
        >
          <UserPlus />
        </NavRow>
        <NavRow
          label="Solicitações"
          active={requests}
          badge={requestCount}
          onClick={() => nav.openRequests()}
        >
          <Inbox />
        </NavRow>
      </nav>
      <h2 className="text-muted px-4 pt-4 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        Mensagens diretas
      </h2>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto p-2 pt-0">
        {entries.length === 0 && (
          <p className="text-muted px-2 py-1 text-xs">
            Seus amigos e conversas aparecem aqui, quem falou por último primeiro.
          </p>
        )}
        {entries.map(({ user, thread }) => {
          const unread = !!thread && threadUnread(thread)
          return (
            <PersonRow
              key={user.id}
              user={user}
              active={selected === user.id}
              bold={unread}
              onClick={() => nav.openFriends(user.id)}
            >
              {unread && <span className="bg-accent mr-2 size-2 rounded-full" aria-label="Novas" />}
            </PersonRow>
          )
        })}
      </div>
      <VoicePanel />
    </aside>
  )
}

function NavRow({
  label,
  active,
  badge = 0,
  onClick,
  children,
}: {
  label: string
  active: boolean
  badge?: number
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors [&_svg]:size-5',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      {children}
      <span className="flex-1">{label}</span>
      {badge > 0 && (
        <span className="bg-accent text-accent-fg flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold">
          {badge > 99 ? '99+' : badge}
        </span>
      )}
    </button>
  )
}

async function run(fn: () => Promise<unknown>, done?: string) {
  try {
    await fn()
    await useFriends.getState().load()
    if (done) toast.success(done)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu certo.')
  }
}

function AddByNickname() {
  const [nickname, setNickname] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!nickname.trim()) return
    setBusy(true)
    try {
      const res = await socialApi.ask(nickname.trim())
      setNickname('')
      await useFriends.getState().load()
      toast.success(
        res.state === 'friends'
          ? `Agora você e ${res.user.nickname} são amigos.`
          : `Pedido enviado para ${res.user.nickname}.`,
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para enviar o pedido.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex w-full max-w-md flex-col gap-2">
      <label htmlFor="add-friend" className="text-left text-sm font-semibold">
        Adicionar pelo nickname
      </label>
      <div className="flex gap-2">
        <Input
          id="add-friend"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          placeholder="Nickname exato"
          autoComplete="off"
        />
        <Button type="submit" variant="primary" disabled={busy || !nickname.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} Enviar pedido
        </Button>
      </div>
    </form>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {label}
      </h2>
      <div className="flex flex-col gap-px">{children}</div>
    </section>
  )
}

function PersonRow({
  user,
  active,
  bold,
  onClick,
  children,
}: {
  user: UserSummary
  active?: boolean
  bold?: boolean
  onClick: () => void
  children?: React.ReactNode
}) {
  const activity = activityLabel(user.presence.activity)
  return (
    <div
      className={cn(
        'group flex items-center gap-1 rounded-lg pr-1 transition-colors',
        active ? 'bg-surface-3' : 'hover:bg-surface-2',
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1.5 text-left"
      >
        <UserHoverCard userId={user.id}>
          <span className="relative">
            <NameAvatar seed={user.id} name={user.nickname} size="sm" src={user.avatarUrl} />
            <span className="absolute -right-0.5 -bottom-0.5">
              <StatusDot status={user.presence.status} />
            </span>
          </span>
        </UserHoverCard>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-sm', bold ? 'font-bold' : 'font-medium')}>
            {user.nickname}
          </span>
          <span className="text-muted block truncate text-xs">
            {activity ?? STATUS_LABEL[user.presence.status]}
          </span>
        </span>
      </button>
      {children}
    </div>
  )
}

/** Nobody chosen: what Sussurros are, and adding someone by nickname. */
function Nobody() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="bg-surface-2 text-accent flex size-16 items-center justify-center rounded-2xl">
        <MessageCircle className="size-8" />
      </span>
      <h1 className="font-display text-2xl font-bold">Sussurros</h1>
      <p className="text-muted max-w-sm text-sm">
        Escolha um amigo para conversar só com ele, ou adicione alguém pelo nickname. Quem está num
        Portal com você também pode receber Sussurros.
      </p>
      <div className="mt-4 flex w-full justify-center">
        <AddByNickname />
      </div>
    </div>
  )
}

type RequestsTab = 'received' | 'sent'

/**
 * Solicitações, in two tabs. Recebidas: message requests (Sussurros from
 * someone who isn't an amigo) and friend requests received. Enviadas: friend
 * requests sent and Sussurros started with someone who hasn't accepted yet.
 */
function Requests() {
  const incoming = useFriends((s) => s.incoming)
  const outgoing = useFriends((s) => s.outgoing)
  const threads = useFriends((s) => s.threads)
  const [tab, setTab] = useState<RequestsTab>('received')
  const fresh = useFreshRequests(incoming)
  const messages = threads.filter((t) => t.request)
  // Someone with both a friend request and a Sussurro waiting shows once, as the friend request.
  const sentMessages = threads.filter(
    (t) => t.awaiting && !outgoing.some((u) => u.id === t.other.id),
  )
  const received = messages.length + incoming.length
  const sent = outgoing.length + sentMessages.length

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border flex h-14 shrink-0 items-center gap-4 border-b px-6">
        <span className="flex items-center gap-3">
          <Inbox className="text-muted size-5" />
          <h1 className="font-semibold">Solicitações</h1>
        </span>
        <span className="bg-border h-5 w-px" aria-hidden="true" />
        <div role="tablist" aria-label="Solicitações" className="flex gap-1">
          <RequestsTabButton
            label="Recebidas"
            count={received}
            active={tab === 'received'}
            onClick={() => setTab('received')}
          />
          <RequestsTabButton
            label="Enviadas"
            count={sent}
            active={tab === 'sent'}
            onClick={() => setTab('sent')}
          />
        </div>
      </header>
      <div role="tabpanel" className="flex-1 overflow-y-auto">
        {tab === 'received' ? (
          received === 0 ? (
            <NoRequests
              title="Nenhuma solicitação recebida."
              hint="Pedidos de amizade e mensagens de quem ainda não é seu amigo aparecem aqui."
            />
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-6">
              {messages.length > 0 && (
                <Section label={`Mensagens — ${messages.length}`}>
                  {messages.map((t) => (
                    <RequestRow
                      key={t.channelId}
                      user={t.other}
                      unread={threadUnread(t)}
                      hint={
                        t.lastSeq - t.readSeq > 0
                          ? `Quer conversar · ${t.lastSeq - t.readSeq} ${t.lastSeq - t.readSeq === 1 ? 'mensagem nova' : 'mensagens novas'}`
                          : 'Quer conversar com você'
                      }
                      onOpen={() => useNav.getState().openFriends(t.other.id)}
                    >
                      <Button size="sm" variant="ghost" onClick={() => void refuse(t)}>
                        Recusar
                      </Button>
                      <Button size="sm" variant="primary" onClick={() => void acceptMessages(t)}>
                        Aceitar
                      </Button>
                    </RequestRow>
                  ))}
                </Section>
              )}
              {incoming.length > 0 && (
                <Section label={`Pedidos de amizade — ${incoming.length}`}>
                  {incoming.map((u) => (
                    <RequestRow
                      key={u.id}
                      user={u}
                      unread={fresh.has(requestKey(u))}
                      hint="Quer ser seu amigo"
                      onOpen={() => openUserCard(u.id)}
                    >
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void run(() => socialApi.drop(u.id))}
                      >
                        Recusar
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          void run(() => socialApi.accept(u.id), 'Agora vocês são amigos.')
                        }
                      >
                        <Check /> Aceitar
                      </Button>
                    </RequestRow>
                  ))}
                </Section>
              )}
            </div>
          )
        ) : sent === 0 ? (
          <NoRequests
            title="Nenhuma solicitação enviada."
            hint="Pedidos de amizade que você mandou e conversas que a outra pessoa ainda não aceitou aparecem aqui."
          />
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-6">
            {sentMessages.length > 0 && (
              <Section label={`Mensagens — ${sentMessages.length}`}>
                {sentMessages.map((t) => (
                  <RequestRow
                    key={t.channelId}
                    user={t.other}
                    hint="Ainda não aceitou sua mensagem"
                    onOpen={() => useNav.getState().openFriends(t.other.id)}
                  >
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => useNav.getState().openFriends(t.other.id)}
                    >
                      <MessageCircle /> Abrir
                    </Button>
                  </RequestRow>
                ))}
              </Section>
            )}
            {outgoing.length > 0 && (
              <Section label={`Pedidos de amizade — ${outgoing.length}`}>
                {outgoing.map((u) => (
                  <RequestRow
                    key={u.id}
                    user={u}
                    hint="Aguardando resposta"
                    onOpen={() => openUserCard(u.id)}
                  >
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void run(() => socialApi.drop(u.id))}
                    >
                      <X /> Cancelar pedido
                    </Button>
                  </RequestRow>
                ))}
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

type Incoming = ReturnType<typeof useFriends.getState>['incoming']

/**
 * Friend requests the user hadn't seen when Solicitações opened, or that
 * arrived while it was open. They count as seen right away, so the dot stays
 * for this visit only.
 */
function useFreshRequests(incoming: Incoming): ReadonlySet<string> {
  const [state, setState] = useState(() => ({ incoming, fresh: unseenRequests(incoming) }))
  let fresh = state.fresh
  if (state.incoming !== incoming) {
    // Before the effect below marks them seen: what's new in this list joins the dots.
    const unseen = unseenRequests(incoming)
    if (unseen.size > 0) fresh = new Set([...fresh, ...unseen])
    setState({ incoming, fresh })
  }
  useEffect(() => {
    useFriends.getState().markRequestsSeen()
  }, [incoming])
  return fresh
}

function unseenRequests(incoming: Incoming): ReadonlySet<string> {
  const { seenRequests } = useFriends.getState()
  return new Set(incoming.filter((u) => requestUnseen(u, seenRequests)).map(requestKey))
}

function RequestsTabButton({
  label,
  count,
  active,
  onClick,
}: {
  label: string
  count: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      {label}
      {count > 0 && (
        <span
          className={cn(
            'flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold',
            active ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-fg',
          )}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  )
}

function NoRequests({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="bg-surface-2 text-muted flex size-16 items-center justify-center rounded-2xl">
        <Inbox className="size-8" />
      </span>
      <p className="font-medium">{title}</p>
      <p className="text-muted max-w-sm text-sm">{hint}</p>
    </div>
  )
}

async function acceptMessages(thread: DmThread) {
  try {
    await useFriends.getState().respond(thread.channelId, 'accepted')
    useNav.getState().openFriends(thread.other.id)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu certo.')
  }
}

async function refuse(thread: DmThread) {
  try {
    await useFriends.getState().respond(thread.channelId, 'ignored')
    toast(`Solicitação de ${thread.other.nickname} recusada.`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu certo.')
  }
}

function RequestRow({
  user,
  hint,
  unread = false,
  onOpen,
  children,
}: {
  user: UserSummary
  hint: string
  /** New to the user: bold name and the dot, like unread Sussurros. */
  unread?: boolean
  onOpen: () => void
  children: React.ReactNode
}) {
  return (
    <div className="border-border hover:bg-surface-2 flex items-center gap-3 rounded-xl border-t px-2 py-2.5 first:border-t-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <UserHoverCard userId={user.id}>
          <span className="relative">
            <NameAvatar seed={user.id} name={user.nickname} size="sm" src={user.avatarUrl} />
            <span className="absolute -right-0.5 -bottom-0.5">
              <StatusDot status={user.presence.status} />
            </span>
          </span>
        </UserHoverCard>
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className={cn('truncate text-sm', unread ? 'font-bold' : 'font-semibold')}>
              {user.nickname}
            </span>
            {unread && (
              <span className="bg-accent size-2 shrink-0 rounded-full" aria-label="Nova" />
            )}
          </span>
          <span className="text-muted block truncate text-xs">{hint}</span>
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  )
}

const me = () => {
  const profile = useAuth.getState().profile
  return { id: profile?.id ?? '', name: profile?.nickname ?? 'Você' }
}
const onSeq = (channelId: string, seq: number) => useFriends.getState().bumpThread(channelId, seq)

/** One Sussurro: its messages, and the call when there is one. */
function Whisper({ userId }: { userId: string }) {
  const thread = useFriends((s) => s.threads.find((t) => t.other.id === userId) ?? null)
  const friend = useFriends((s) => s.friends.find((f) => f.id === userId) ?? null)
  const [error, setError] = useState<string | null>(null)

  // Opening someone without a Sussurro yet creates it (if they may be whispered to).
  useEffect(() => {
    if (thread) return
    let cancelled = false
    useFriends
      .getState()
      .openThread(userId)
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [thread, userId])

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-muted max-w-sm text-sm">{error}</p>
        <Button variant="ghost" onClick={() => openUserCard(userId)}>
          <User /> Ver perfil
        </Button>
      </div>
    )
  }
  if (!thread) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="text-accent size-6 animate-spin" />
      </div>
    )
  }
  return <WhisperThread thread={thread} isFriend={!!friend} />
}

function WhisperThread({ thread, isFriend }: { thread: DmThread; isFriend: boolean }) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const other = useFriends((s) => s.friends.find((f) => f.id === thread.other.id) ?? thread.other)
  const callHere = useCall((s) => s.target?.channelId === thread.channelId)
  const status = useCall((s) => s.status)
  const conversation = useMemo(() => openChannel(thread.channelId, me, onSeq), [thread.channelId])
  const backend = useMemo<ChatBackend>(
    () => ({
      id: thread.channelId,
      store: conversation.store,
      actions: makeChatActions(() => conversation),
      me: myId,
      nameOf: (identity) => (identity === other.id ? other.nickname : null),
      placeholder: `Sussurrar para ${other.nickname}`,
      audience: 'no Sussurro',
      oneOnOne: true,
    }),
    [thread.channelId, conversation, myId, other.id, other.nickname],
  )
  useMarkWhisperRead(thread.channelId, conversation)
  const activity = activityLabel(other.presence.activity)
  const inCall = callHere && status.state === 'connected'
  const ringing = useOutgoingRing((r) => r.channelId === thread.channelId)
  const showProfile = useProfileShown((s) => s.shown)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <button
          type="button"
          onClick={toggleProfile}
          className="flex min-w-0 items-center gap-3 text-left"
        >
          <span className="relative">
            <NameAvatar seed={other.id} name={other.nickname} size="sm" src={other.avatarUrl} />
            <span className="absolute -right-0.5 -bottom-0.5">
              <StatusDot status={other.presence.status} />
            </span>
          </span>
          <span className="min-w-0">
            <span className="font-display block truncate font-bold">{other.nickname}</span>
            <span className="text-muted block truncate text-xs">
              {STATUS_LABEL[other.presence.status]}
              {activity && ` · ${activity}`}
            </span>
          </span>
        </button>
        <div className="ml-auto flex items-center gap-1">
          {callHere ? (
            <Button size="sm" variant="danger" onClick={() => useCall.getState().leave()}>
              <PhoneOff /> {status.state === 'connected' ? 'Desligar' : 'Cancelar'}
            </Button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => void callPeer({ ...thread, other })}>
              <Phone /> Chamar
            </Button>
          )}
          {!inCall && (
            <Tooltip content={showProfile ? 'Esconder o perfil' : 'Mostrar o perfil'}>
              <button
                type="button"
                aria-label={showProfile ? 'Esconder o perfil' : 'Mostrar o perfil'}
                aria-pressed={showProfile}
                onClick={toggleProfile}
                className={cn(
                  'flex size-8 items-center justify-center rounded-lg',
                  showProfile
                    ? 'bg-surface-3 text-fg'
                    : 'text-muted hover:bg-surface-2 hover:text-fg',
                )}
              >
                <UserRound className="size-4" />
              </button>
            </Tooltip>
          )}
          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                aria-label="Mais ações"
                className="text-muted hover:bg-surface-2 hover:text-fg flex size-8 items-center justify-center rounded-lg"
              >
                <MoreHorizontal className="size-4" />
              </button>
            </MenuTrigger>
            <MenuContent align="end" className="w-52">
              <MenuItem onSelect={() => openUserCard(other.id)}>
                <User /> Ver perfil
              </MenuItem>
              {isFriend && (
                <MenuItem
                  onSelect={() => {
                    if (window.confirm(`Deixar de ser amigo de ${other.nickname}?`)) {
                      void run(() => socialApi.drop(other.id))
                    }
                  }}
                >
                  <UserMinus /> Remover amigo
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem
                className="text-danger"
                onSelect={() => {
                  if (
                    window.confirm(`Bloquear ${other.nickname}? Vocês não trocam mais Sussurros.`)
                  ) {
                    void run(() => socialApi.block(other.id), 'Bloqueado.').then(() => {
                      void useFriends.getState().loadThreads()
                      useNav.getState().openFriends()
                    })
                  }
                }}
              >
                <Ban /> Bloquear
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </header>

      {callHere && inCall && ringing && (
        <div
          className="bg-accent/15 text-accent flex items-center justify-center gap-2 py-2 text-sm"
          role="status"
        >
          <Phone className="size-4 animate-pulse" /> Chamando {other.nickname}…
        </div>
      )}
      {callHere && !inCall && (
        <div
          className="bg-surface-2 text-muted flex items-center justify-center gap-2 py-2 text-sm"
          role="status"
        >
          <Loader2 className="size-4 animate-spin" />
          {status.state === 'connecting' ? `Chamando ${other.nickname}…` : 'A chamada caiu.'}
        </div>
      )}

      {inCall && status.state === 'connected' ? (
        <WhisperCall backend={backend} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {thread.request && <RequestBanner thread={thread} name={other.nickname} />}
            <div className="flex min-h-0 w-full flex-1 flex-col">
              <ChatProvider value={backend}>
                <ChatPanel />
              </ChatProvider>
            </div>
          </div>
          {showProfile && <ProfilePanel userId={other.id} />}
        </div>
      )}
    </div>
  )
}

/** Whether a Sussurro shows the person's profile on the right (kept between Sussurros). */
const useProfileShown = create<{ shown: boolean }>()(() => ({ shown: true }))
const toggleProfile = () => useProfileShown.setState((s) => ({ shown: !s.shown }))

/** A message request open: accept it (or just answer), refuse it, or block. */
function RequestBanner({ thread, name }: { thread: DmThread; name: string }) {
  return (
    <div className="border-border bg-surface-2/60 flex flex-wrap items-center gap-3 border-b px-4 py-3">
      <Inbox className="text-accent size-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm">
        <strong className="font-semibold">{name}</strong> ainda não é seu amigo e quer conversar.
        <span className="text-muted"> Responder também aceita.</span>
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            void refuse(thread)
            useNav.getState().openRequests()
          }}
        >
          Recusar
        </Button>
        <Button size="sm" variant="primary" onClick={() => void acceptMessages(thread)}>
          Aceitar
        </Button>
      </div>
    </div>
  )
}

/**
 * A Sussurro during a call: the stage beside the Sussurro's own messages. The
 * music and watch party open in their own panel, beside the stage.
 */
function WhisperCall({ backend }: { backend: ChatBackend }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <Stage />
        <div className="border-border flex min-h-0 w-96 shrink-0 flex-col border-l">
          <ChatProvider value={backend}>
            <ChatPanel />
          </ChatProvider>
        </div>
      </div>
    </div>
  )
}

/** Remembers how far the user read, while the Sussurro is on screen and the app focused. */
function useMarkWhisperRead(channelId: string, conversation: ReturnType<typeof openChannel>) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let sent = 0
    const check = () => {
      if (timer || !viewingWhisper(channelId)) return
      timer = setTimeout(() => {
        timer = null
        const seq = conversation.seq
        if (!seq || !viewingWhisper(channelId)) return
        useFriends.getState().markRead(channelId, seq)
        if (seq > sent) {
          sent = seq
          void channelApi.read(channelId, seq).catch(() => undefined)
        }
      }, 600)
    }
    void conversation.ready.then(check)
    const stopStore = conversation.store.subscribe(check)
    const stopFriends = useFriends.subscribe(check)
    window.addEventListener('focus', check)
    return () => {
      if (timer) clearTimeout(timer)
      stopStore()
      stopFriends()
      window.removeEventListener('focus', check)
    }
  }, [channelId, conversation])
}
