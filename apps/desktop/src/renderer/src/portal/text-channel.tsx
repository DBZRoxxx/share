import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { Hash, UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { channelApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { ChatProvider, makeChatActions, type ChatBackend } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { openChannel } from './channel-chat'
import { viewingChannel } from './live'
import { usePortalUi } from './portal-ui'

const me = () => {
  const profile = useAuth.getState().profile
  return { id: profile?.id ?? '', name: profile?.nickname ?? 'Você' }
}
const onSeq = (channelId: string, seq: number) => usePortals.getState().bumpChannel(channelId, seq)

/** A text channel: its messages, with the same chat as the voice rooms. */
export function TextChannelView({
  portal,
  channel,
}: {
  portal: PortalSummary
  channel: PortalChannel
}) {
  const myId = useAuth((s) => s.profile?.id ?? '')
  const members = usePortals((s) => s.members[portal.id])
  const membersOpen = usePortalUi((s) => s.membersOpen)
  const canInvite = portal.role === 'admin' || portal.invitePolicy === 'members'

  // Kept open across channel switches (see channel-chat.ts).
  const conversation = useMemo(() => openChannel(channel.id, me, onSeq), [channel.id])
  const backend = useMemo<ChatBackend>(() => {
    const names = new Map(members?.map((m) => [m.userId, m.nickname]))
    return {
      id: channel.id,
      store: conversation.store,
      actions: makeChatActions(() => conversation),
      me: myId,
      nameOf: (identity) => names.get(identity) ?? null,
      placeholder: `Mensagem em #${channel.name}`,
      audience: 'no canal',
    }
  }, [channel.id, channel.name, conversation, members, myId])

  useMarkRead(channel.id, conversation)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <Hash className="text-muted size-5 shrink-0" />
        <h1 className="font-display truncate font-bold">{channel.name}</h1>
        {channel.topic && (
          <p className="text-muted border-border min-w-0 truncate border-l pl-3 text-sm">
            {channel.topic}
          </p>
        )}
        <div className="ml-auto flex items-center gap-1">
          {canInvite && (
            <HeaderButton
              label="Convidar pessoas"
              onClick={() => usePortalUi.getState().set({ inviteOpen: true })}
            >
              <UserPlus />
            </HeaderButton>
          )}
          <HeaderButton
            label={membersOpen ? 'Esconder membros' : 'Mostrar membros'}
            onClick={() => usePortalUi.getState().toggleMembers()}
            active={membersOpen}
          >
            <Users />
          </HeaderButton>
        </div>
      </header>
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col">
        <ChatProvider value={backend}>
          <ChatPanel />
        </ChatProvider>
      </div>
    </div>
  )
}

/** Remembers how far the user read, while the channel is on screen and the app focused. */
export function useMarkRead(channelId: string, conversation: ReturnType<typeof openChannel>) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let sent = 0
    const check = () => {
      if (timer || !viewingChannel(channelId)) return
      timer = setTimeout(() => {
        timer = null
        const seq = conversation.seq
        if (!seq || !viewingChannel(channelId)) return
        usePortals.getState().markRead(channelId, seq)
        if (seq > sent) {
          sent = seq
          void channelApi.read(channelId, seq).catch(() => undefined)
        }
      }, 600)
    }
    void conversation.ready.then(check)
    const stopStore = conversation.store.subscribe(check)
    const stopPortals = usePortals.subscribe(check)
    window.addEventListener('focus', check)
    return () => {
      if (timer) clearTimeout(timer)
      stopStore()
      stopPortals()
      window.removeEventListener('focus', check)
    }
  }, [channelId, conversation])
}

function HeaderButton({
  label,
  onClick,
  children,
  active,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  active?: boolean
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'flex size-8 items-center justify-center rounded-lg transition-colors [&_svg]:size-[18px]',
          active ? 'text-fg bg-surface-2' : 'text-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}
