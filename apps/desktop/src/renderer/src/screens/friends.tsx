import { useRoomContext } from '@livekit/components-react'
import { activityLabel, type DmThread, type UserSummary } from '@share/shared/social'
import {
  Ban,
  Check,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PhoneOff,
  User,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { STATUS_LABEL, StatusDot } from '@/components/account-ui'
import { HomeTabs } from '@/components/home-tabs'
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
import { openUserCard } from '@/components/user-card'
import { channelApi } from '@/lib/portal-api'
import { socialApi } from '@/lib/social-api'
import { cn } from '@/lib/utils'
import { openChannel } from '@/portal/channel-chat'
import { viewingWhisper } from '@/portal/live'
import { ChatProvider, makeChatActions, type ChatBackend } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { ControlBar } from '@/room/control-bar'
import { NameAvatar } from '@/room/media-tile'
import { useRoomUi } from '@/room/room-ui'
import { SidePanel } from '@/room/side-panel'
import { Stage } from '@/room/stage'
import { useRoomChatBackend } from '@/room/use-chat'
import { callPeer, useOutgoingRing } from '@/social/ring'
import { useAuth } from '@/stores/auth'
import { useCall, type CallStatus } from '@/stores/call'
import { threadUnread, useFriends } from '@/stores/friends'
import { useNav } from '@/stores/nav'

/** Companheiros and Sussurros: who you play with, and talking to one of them. */
export function FriendsScreen({ userId }: { userId: string | null }) {
  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <HomeTabs current="friends" />
      </TitleBar>
      <div className="flex min-h-0 flex-1">
        <Sidebar selected={userId} />
        <main className="flex min-w-0 flex-1 flex-col">
          {userId ? <Whisper key={userId} userId={userId} /> : <Nobody />}
        </main>
      </div>
    </div>
  )
}

function Sidebar({ selected }: { selected: string | null }) {
  const friends = useFriends((s) => s.friends)
  const incoming = useFriends((s) => s.incoming)
  const outgoing = useFriends((s) => s.outgoing)
  const threads = useFriends((s) => s.threads)
  const online = friends.filter((f) => f.presence.status !== 'offline')
  const offline = friends.filter((f) => f.presence.status === 'offline')
  const open = (id: string) => useNav.getState().openFriends(id)

  return (
    <aside className="border-border bg-surface flex w-80 shrink-0 flex-col border-r">
      <AddByNickname />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2">
        {incoming.length > 0 && (
          <Section label={`Pedidos recebidos — ${incoming.length}`}>
            {incoming.map((u) => (
              <PersonRow key={u.id} user={u} onClick={() => openUserCard(u.id)}>
                <IconAction
                  label="Aceitar"
                  onClick={() =>
                    void run(() => socialApi.accept(u.id), 'Agora vocês são companheiros.')
                  }
                  className="text-success"
                >
                  <Check />
                </IconAction>
                <IconAction label="Recusar" onClick={() => void run(() => socialApi.drop(u.id))}>
                  <X />
                </IconAction>
              </PersonRow>
            ))}
          </Section>
        )}

        {threads.length > 0 && (
          <Section label="Sussurros">
            {threads.slice(0, 20).map((t) => (
              <PersonRow
                key={t.channelId}
                user={t.other}
                active={selected === t.other.id}
                bold={threadUnread(t)}
                onClick={() => open(t.other.id)}
              >
                {threadUnread(t) && (
                  <span className="bg-accent size-2 rounded-full" aria-label="Novas" />
                )}
              </PersonRow>
            ))}
          </Section>
        )}

        <Section label={`Companheiros online — ${online.length}`}>
          {online.length === 0 && (
            <p className="text-muted px-2 py-1 text-xs">Nenhum companheiro online agora.</p>
          )}
          {online.map((u) => (
            <FriendRow key={u.id} user={u} active={selected === u.id} />
          ))}
        </Section>
        {offline.length > 0 && (
          <Section label={`Offline — ${offline.length}`}>
            {offline.map((u) => (
              <FriendRow key={u.id} user={u} active={selected === u.id} />
            ))}
          </Section>
        )}

        {outgoing.length > 0 && (
          <Section label={`Pedidos enviados — ${outgoing.length}`}>
            {outgoing.map((u) => (
              <PersonRow key={u.id} user={u} onClick={() => openUserCard(u.id)}>
                <IconAction
                  label="Cancelar pedido"
                  onClick={() => void run(() => socialApi.drop(u.id))}
                >
                  <X />
                </IconAction>
              </PersonRow>
            ))}
          </Section>
        )}
      </div>
    </aside>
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
          ? `Agora você e ${res.user.nickname} são companheiros.`
          : `Pedido enviado para ${res.user.nickname}.`,
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para enviar o pedido.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="border-border flex flex-col gap-2 border-b p-3"
    >
      <label htmlFor="add-friend" className="text-sm font-semibold">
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
        <Button
          type="submit"
          variant="primary"
          size="icon"
          aria-label="Enviar pedido"
          disabled={busy || !nickname.trim()}
        >
          {busy ? <Loader2 className="animate-spin" /> : <UserPlus />}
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
        <span className="relative">
          <NameAvatar seed={user.id} name={user.nickname} size="sm" src={user.avatarUrl} />
          <span className="absolute -right-0.5 -bottom-0.5">
            <StatusDot status={user.presence.status} />
          </span>
        </span>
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

function FriendRow({ user, active }: { user: UserSummary; active: boolean }) {
  return (
    <PersonRow user={user} active={active} onClick={() => useNav.getState().openFriends(user.id)}>
      <IconAction
        label={`Sussurrar para ${user.nickname}`}
        onClick={() => useNav.getState().openFriends(user.id)}
      >
        <MessageCircle />
      </IconAction>
    </PersonRow>
  )
}

function IconAction({
  label,
  onClick,
  children,
  className,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  className?: string
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={cn(
          'text-muted hover:bg-surface-3 hover:text-fg flex size-7 items-center justify-center rounded-lg [&_svg]:size-4',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}

function Nobody() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="bg-surface-2 text-accent flex size-16 items-center justify-center rounded-2xl">
        <MessageCircle className="size-8" />
      </span>
      <h1 className="font-display text-2xl font-bold">Sussurros</h1>
      <p className="text-muted max-w-sm text-sm">
        Escolha um companheiro para conversar só com ele, ou adicione alguém pelo nickname. Quem
        está num Portal com você também pode receber Sussurros.
      </p>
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
    }),
    [thread.channelId, conversation, myId, other.id, other.nickname],
  )
  useMarkWhisperRead(thread.channelId, conversation)
  const activity = activityLabel(other.presence.activity)
  const inCall = callHere && status.state === 'connected'
  const ringing = useOutgoingRing((r) => r.channelId === thread.channelId)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border flex h-14 shrink-0 items-center gap-3 border-b px-4">
        <button
          type="button"
          onClick={() => openUserCard(other.id)}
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
                    if (window.confirm(`Deixar de ser companheiro de ${other.nickname}?`)) {
                      void run(() => socialApi.drop(other.id))
                    }
                  }}
                >
                  <UserMinus /> Remover companheiro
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
        <WhisperCall backend={backend} controller={status.controller} label={other.nickname} />
      ) : (
        <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col">
          <ChatProvider value={backend}>
            <ChatPanel />
          </ChatProvider>
        </div>
      )}
    </div>
  )
}

/**
 * A Sussurro during a call: the stage beside the Sussurro's own messages. The
 * control bar's music and people buttons swap the messages for those panels.
 */
function WhisperCall({
  backend,
  controller,
  label,
}: {
  backend: ChatBackend
  controller: Extract<CallStatus, { state: 'connected' }>['controller']
  label: string
}) {
  const panel = useRoomUi((s) => s.panel)
  const room = useRoomContext()
  const roomId = useCall((s) => s.target?.roomId ?? '')
  const callChat = useRoomChatBackend(room, roomId, label)
  const showCallPanel = panel === 'music' || panel === 'people'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1">
        <Stage />
        {showCallPanel ? (
          <SidePanel chat={callChat} />
        ) : (
          <div className="border-border flex min-h-0 w-96 shrink-0 flex-col border-l">
            <ChatProvider value={backend}>
              <ChatPanel />
            </ChatProvider>
          </div>
        )}
      </div>
      <ControlBar controller={controller} onLeave={() => useCall.getState().leave()} />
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
