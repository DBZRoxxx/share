import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import {
  canPublish,
  canRoll,
  canRunTable,
  TABLE_SYSTEMS,
  TAG_LABEL,
  type TableDetail,
  type TableTag,
} from '@share/shared/table'
import {
  ArrowLeft,
  CalendarClock,
  Eye,
  Loader2,
  Settings,
  Swords,
  UserPlus,
  WifiOff,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { StatusDot } from '@/components/account-ui'
import { UserHoverCard } from '@/components/user-hover-card'
import { Button } from '@/components/ui/button'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { openChannel, type ChannelAuthor } from '@/portal/channel-chat'
import { callTarget } from '@/portal/join-channel'
import { useNameColors } from '@/portal/permissions'
import { usePortalUi } from '@/portal/portal-ui'
import { useChannelReading } from '@/portal/text-channel'
import { ChatProvider, makeChatActions, type ChatBackend } from '@/room/chat-context'
import { ChatPanel } from '@/room/chat-panel'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { usePortals } from '@/stores/portals'
import { ItemsWindow } from '@/items/items-window'
import { NewCharacterDialog } from '@/sheets/new-character'
import { LobbyCharacters, useTableFichas } from '@/sheets/table-characters'
import { openSheets, useTableUi } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'
import { sessionWhen } from './format'
import { TableSettingsDialog } from './table-settings'
import { TableStage } from './table-stage'
import { useDiceRolls } from './dice-fx'
import { speakerOf, useSpeaking } from './speaking'
import { rollAtTable, useRollSuggestions } from './table-rolls'

const authorAt = (channelId: string): ChannelAuthor => {
  const profile = useAuth.getState().profile
  const id = profile?.id ?? ''
  const as = speakerOf(useTables.getState().details[channelId], id)
  return { id, name: profile?.nickname ?? 'Você', ...(as && { as }) }
}
const onSeq = (channelId: string, seq: number) => usePortals.getState().bumpChannel(channelId, seq)

/** A mesa: its lobby (next session, who plays, chat) or, once seated, the game itself. */
export function TableView({ portal, channel }: { portal: PortalSummary; channel: PortalChannel }) {
  const detail = useTables((s) => s.details[channel.id] ?? null)
  const myId = useAuth((s) => s.profile?.id ?? '')
  const here = useCall((s) => s.target?.channelId === channel.id)
  const status = useCall((s) => s.status)
  // "Saguão" during a call: the lobby over the stage, for this connection only
  // (joining again lands on the mesa).
  const lobbyRoom = useTableUi((s) => s.lobbyRoom)
  const setLobbyRoom = useTableUi((s) => s.setLobbyRoom)
  const creating = useTableUi((s) => s.creating === channel.id)

  // Opening the mesa takes a place at it (as Espectador the first time).
  useEffect(() => {
    void tableApi
      .join(channel.id)
      .then((d) => useTables.getState().set(d))
      .catch((e: unknown) =>
        toast.error(e instanceof Error ? e.message : 'Não deu para abrir a mesa.'),
      )
  }, [channel.id])

  const conversation = useMemo(
    () => openChannel(channel.id, () => authorAt(channel.id), onSeq),
    [channel.id],
  )
  // At the mesa people go by their character.
  const names = useMemo(
    () => new Map(detail?.members.map((m) => [m.userId, m.characterName ?? m.nickname])),
    [detail],
  )
  const { speaking, portraits } = useSpeaking(detail, myId)
  const bits = channel.permissions
  const canSend = has(bits, P.SEND_MESSAGES)
  const mayRoll = !!detail && canRoll(detail.me) && canSend
  const nameColor = useNameColors(portal.id)
  const rollSuggestions = useRollSuggestions(detail, myId)
  // The chat is closed and opened many times while playing: always at the end.
  const reading = useChannelReading(channel.id, conversation, true)
  const portalMembers = usePortals((s) => s.members[portal.id])
  const myName = useAuth((s) => s.profile?.nickname ?? '')
  const backend = useMemo<ChatBackend>(
    () => ({
      id: channel.id,
      store: conversation.store,
      actions: makeChatActions(() => conversation),
      me: myId,
      nameOf: (identity) => names.get(identity) ?? null,
      characterOf: (identity) => speakerOf(detail, identity),
      portraits,
      speaking,
      placeholder: mayRoll ? 'Mensagem ou /r' : 'Escreva à mesa',
      audience: 'na mesa',
      reading,
      mentionable: portalMembers?.map((m) => m.nickname),
      mentionPeople: portalMembers
        ?.filter((m) => !m.pending)
        .map((m) => ({ id: m.userId, nickname: m.nickname, avatarUrl: m.avatarUrl })),
      myName,
      canSend,
      canAttach: has(bits, P.ATTACH_FILES),
      canMentionHere: has(bits, P.MENTION_HERE),
      nameColor,
      roll: mayRoll
        ? {
            suggestions: rollSuggestions,
            run: (expr, label) => rollAtTable(channel.id, expr, label),
          }
        : undefined,
    }),
    [
      channel.id,
      conversation,
      myId,
      detail,
      names,
      portraits,
      speaking,
      mayRoll,
      rollSuggestions,
      reading,
      portalMembers,
      myName,
      canSend,
      bits,
      nameColor,
    ],
  )
  useDiceRolls(channel.id, conversation.store)
  useTableFichas(channel.id)

  if (!detail) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="text-accent size-6 animate-spin" />
      </div>
    )
  }

  const room = here && status.state === 'connected' ? status.room : null
  const playing = !!room && lobbyRoom !== room
  const dialogs = (
    <>
      <TableSettingsDialog table={detail} />
      <ItemsWindow table={detail} />
      <NewCharacterDialog
        table={detail}
        open={creating}
        onClose={() => useTableUi.getState().setCreating(null)}
        onCreated={(id) => openSheets(channel.id, id)}
      />
    </>
  )
  if (playing) {
    return (
      <>
        <TableStage table={detail} chat={backend} onLobby={() => setLobbyRoom(room)} />
        {dialogs}
      </>
    )
  }
  return (
    <>
      <Lobby
        portal={portal}
        channel={channel}
        table={detail}
        chat={backend}
        onBack={room ? () => setLobbyRoom(null) : undefined}
      />
      {dialogs}
    </>
  )
}

function Lobby({
  portal,
  channel,
  table,
  chat,
  onBack,
}: {
  portal: PortalSummary
  channel: PortalChannel
  table: TableDetail
  chat: ChatBackend
  /** Opened from "Saguão" during the call: back to the mesa. */
  onBack?: () => void
}) {
  const here = useCall((s) => s.target?.channelId === channel.id)
  const status = useCall((s) => s.status)
  const elsewhere = useCall((s) =>
    s.target && s.target.channelId !== channel.id ? s.target : null,
  )
  const inVoice = usePortals((s) => s.voice[channel.id]?.length ?? 0)
  const seat = () => {
    if (!channel.roomId) return
    useCall.getState().join(callTarget(portal, channel, channel.roomId))
  }
  const byTag = (tag: TableTag) => table.members.filter((m) => m.tag === tag)
  const next = table.session.next
  const myId = table.me?.userId
  const answer = next
    ? next.going.includes(myId ?? '')
      ? 'yes'
      : next.notGoing.includes(myId ?? '')
        ? 'no'
        : null
    : null
  const rsvp = (a: 'yes' | 'no') =>
    tableApi
      .rsvp(channel.id, a)
      .then((d) => useTables.getState().set(d))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Não deu certo.'))

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-8 py-8">
          <header className="flex items-start gap-4">
            <span className="bg-felt border-wood text-parchment flex size-14 shrink-0 items-center justify-center rounded-2xl border-4">
              <Swords className="size-7" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-2xl font-bold">{table.name}</h1>
              <p className="text-muted text-sm">
                {table.systems.map((s) => TABLE_SYSTEMS[s].name).join(' · ')}
              </p>
              {inVoice > 0 && (
                <p className="text-muted mt-1 text-xs">
                  {inVoice === 1 ? '1 pessoa na mesa agora' : `${inVoice} pessoas na mesa agora`}
                </p>
              )}
            </div>
            {/* People come in through the Portal: its invite is the mesa's too. */}
            {has(portal.permissions, P.CREATE_INVITES) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => usePortalUi.getState().set({ inviteOpen: true })}
              >
                <UserPlus /> Convidar jogadores
              </Button>
            )}
            <button
              type="button"
              aria-label="Configurar a mesa"
              onClick={() => usePortalUi.getState().set({ tableSettings: channel.id })}
              className="text-muted hover:bg-surface-2 hover:text-fg flex size-9 items-center justify-center rounded-lg"
            >
              <Settings className="size-4" />
            </button>
          </header>

          {next && (
            <section className="border-border bg-surface flex flex-wrap items-center gap-4 rounded-2xl border p-4">
              <CalendarClock className="text-accent size-6" />
              <div className="min-w-0 flex-1">
                <p className="text-muted text-xs font-semibold tracking-widest uppercase">
                  Próxima sessão
                </p>
                <p className="font-display text-lg font-bold">{sessionWhen(next.at)}</p>
                {next.note && <p className="text-muted text-sm">{next.note}</p>}
                <p className="text-muted mt-1 text-xs">
                  {next.going.length || next.notGoing.length
                    ? `${next.going.length} ${next.going.length === 1 ? 'vai' : 'vão'}`
                    : 'Ninguém respondeu ainda'}
                  {next.notGoing.length > 0 &&
                    ` · ${next.notGoing.length} não ${next.notGoing.length === 1 ? 'vai' : 'vão'}`}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={answer === 'yes' ? 'primary' : 'secondary'}
                  onClick={() => void rsvp('yes')}
                >
                  Vou
                </Button>
                <Button
                  size="sm"
                  variant={answer === 'no' ? 'primary' : 'ghost'}
                  onClick={() => void rsvp('no')}
                >
                  Não vou
                </Button>
              </div>
            </section>
          )}

          <section className="flex flex-col items-center gap-2 py-2">
            {onBack ? (
              <Button size="lg" variant="primary" onClick={onBack}>
                <ArrowLeft /> Voltar à mesa
              </Button>
            ) : here && status.state === 'connecting' ? (
              <Button size="lg" variant="primary" disabled>
                <Loader2 className="animate-spin" /> Sentando à mesa…
              </Button>
            ) : here && (status.state === 'error' || status.state === 'disconnected') ? (
              <div className="flex flex-col items-center gap-2 text-center">
                <p className="text-danger flex items-center gap-2 text-sm">
                  <WifiOff className="size-4" /> {status.message}
                </p>
                <Button variant="primary" onClick={() => useCall.getState().retry()}>
                  Tentar de novo
                </Button>
              </div>
            ) : (
              <Button
                size="lg"
                variant="primary"
                onClick={seat}
                disabled={!has(channel.permissions, P.CONNECT)}
                title={
                  has(channel.permissions, P.CONNECT)
                    ? undefined
                    : 'Você não tem permissão para entrar nesta mesa.'
                }
              >
                {canPublish(table.me) ? <Swords /> : <Eye />}
                {canPublish(table.me) ? 'Sentar à mesa' : 'Assistir a mesa'}
              </Button>
            )}
            {!onBack && !canPublish(table.me) && (
              <p className="text-muted text-xs">
                Espectadores assistem e escrevem. O Mestre pode te sentar como Jogador.
              </p>
            )}
            {elsewhere && (
              <p className="text-muted text-xs">
                Você sai de {elsewhere.name} ({elsewhere.place}).
              </p>
            )}
          </section>

          <LobbyCharacters table={table} />

          {(['mestre', 'jogador', 'espectador'] as const).map((tag) => {
            const list = byTag(tag)
            if (!list.length) return null
            return (
              <section key={tag}>
                <h2 className="text-muted mb-2 text-[11px] font-semibold tracking-widest uppercase">
                  {tag === 'mestre' ? 'Mestre' : tag === 'jogador' ? 'Jogadores' : 'Espectadores'} —{' '}
                  {list.length}
                </h2>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {list.map((m) => (
                    <li
                      key={m.userId}
                      className="border-border flex items-center gap-2.5 rounded-xl border px-3 py-2"
                    >
                      <UserHoverCard userId={m.userId}>
                        <span className="relative">
                          <NameAvatar
                            seed={m.userId}
                            name={m.nickname}
                            size="sm"
                            src={m.avatarUrl}
                          />
                          <span className="absolute -right-0.5 -bottom-0.5">
                            <StatusDot status={m.status} />
                          </span>
                        </span>
                      </UserHoverCard>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {m.nickname}
                      </span>
                      <span
                        className={cn(
                          'rounded px-1.5 py-px text-[10px] font-semibold tracking-wide',
                          m.tag === 'mestre'
                            ? 'bg-accent/15 text-accent'
                            : 'bg-surface-2 text-muted',
                        )}
                      >
                        {TAG_LABEL[m.tag].toUpperCase()}
                      </span>
                      {m.admin && (
                        <span className="text-muted text-[10px] font-semibold">ADMIN</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
          {canRunTable(table.me) && !next && (
            <p className="text-muted text-sm">
              Dica: marque a próxima sessão em{' '}
              <button
                type="button"
                className="text-accent underline-offset-2 hover:underline"
                onClick={() => usePortalUi.getState().set({ tableSettings: channel.id })}
              >
                Configurar a mesa
              </button>
              . Todo o Portal fica sabendo.
            </p>
          )}
        </div>
      </div>
      <aside className="border-border bg-surface flex w-96 shrink-0 flex-col border-l">
        <p className="text-muted px-4 pt-3 text-[11px] font-semibold tracking-widest uppercase">
          Chat da mesa
        </p>
        <ChatProvider value={chat}>
          <ChatPanel />
        </ChatProvider>
      </aside>
    </div>
  )
}
