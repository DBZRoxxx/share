import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { channelApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import {
  ChatProvider,
  makeChatActions,
  type ChatBackend,
  type ChatReading,
} from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { useAuth } from '@/stores/auth'
import { findChannel, usePortals } from '@/stores/portals'
import { openChannel } from './channel-chat'
import { ChannelIcon } from './channel-icon'
import { viewingChannel } from './live'
import { useNameColors } from './permissions'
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
  const myName = useAuth((s) => s.profile?.nickname ?? '')
  const members = usePortals((s) => s.members[portal.id])
  const membersOpen = usePortalUi((s) => s.membersOpen)
  const canInvite = has(portal.permissions, P.CREATE_INVITES)
  const bits = channel.permissions
  const nameColor = useNameColors(portal.id)

  // Kept open across channel switches (see channel-chat.ts).
  const conversation = useMemo(() => openChannel(channel.id, me, onSeq), [channel.id])
  const reading = useChannelReading(channel.id, conversation)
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
      reading,
      mentionable: members?.map((m) => m.nickname),
      mentionPeople: members
        ?.filter((m) => !m.pending)
        .map((m) => ({ id: m.userId, nickname: m.nickname, avatarUrl: m.avatarUrl })),
      myName,
      canSend: has(bits, P.SEND_MESSAGES),
      canAttach: has(bits, P.ATTACH_FILES),
      canMentionHere: has(bits, P.MENTION_HERE),
      nameColor,
    }
  }, [channel.id, channel.name, conversation, members, myId, myName, reading, bits, nameColor])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <ChannelIcon channel={channel} className="text-muted size-5" />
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
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <ChatProvider value={backend}>
          <ChatPanel />
        </ChatProvider>
      </div>
    </div>
  )
}

/** How long reads gather before being saved on the server. */
const READ_SAVE_MS = 600

/**
 * Reading a Portal channel by what is on screen: the newest message the user
 * has seen there (everything, once the end of the chat is in view) becomes the
 * channel's read position, which clears its unread mark and the mentions up to
 * it. Saved on the server a moment later.
 */
export function useChannelReading(
  channelId: string,
  conversation: ReturnType<typeof openChannel>,
  openAtEnd = false,
): ChatReading {
  // Fixed while the channel is open: where "new" started.
  const [readSeq] = useState(() => findChannel(channelId)?.portal.reads[channelId] ?? 0)
  const save = useRef<{ timer: ReturnType<typeof setTimeout> | null; sent: number }>({
    timer: null,
    sent: 0,
  })
  useEffect(() => {
    const pending = save.current
    return () => {
      if (pending.timer) clearTimeout(pending.timer)
    }
  }, [])

  return useMemo<ChatReading>(
    () => ({
      readSeq,
      seqOf: (id) => conversation.seqOf(id),
      ready: conversation.ready,
      openAtEnd,
      onView: (ids, atEnd) => {
        if (!viewingChannel(channelId)) return
        let seq = 0
        for (const id of ids) seq = Math.max(seq, conversation.seqOf(id) ?? 0)
        // At the end, reactions, edits and deletions after the last message are read too.
        if (atEnd) seq = Math.max(seq, conversation.seq)
        const read = findChannel(channelId)?.portal.reads[channelId] ?? 0
        if (seq <= read) return
        usePortals.getState().markRead(channelId, seq)
        const pending = save.current
        if (pending.timer) return
        pending.timer = setTimeout(() => {
          pending.timer = null
          const latest = findChannel(channelId)?.portal.reads[channelId] ?? 0
          if (latest <= pending.sent) return
          pending.sent = latest
          void channelApi.read(channelId, latest).catch(() => undefined)
        }, READ_SAVE_MS)
      },
    }),
    [channelId, conversation, readSeq, openAtEnd],
  )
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
