import type { PortalChannel, PortalSummary, VoiceParticipant } from '@share/shared/portal'
import { ATTR_DEAFENED, parseParticipantMeta } from '@share/shared'
import { has, P } from '@share/shared/permissions'
import type { TableTag } from '@share/shared/table'
import {
  ArrowLeft,
  ChevronDown,
  Crown,
  Eye,
  HeadphoneOff,
  LogOut,
  MessageCircle,
  MicOff,
  Plus,
  Settings,
  Shield,
  Swords,
  UserPlus,
  Video,
  VolumeX,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useParticipants } from '@livekit/components-react'
import { toast } from 'sonner'
import { useSpeakingIds } from '@/call/speaking'
import { VoicePanel } from '@/call/voice-panel'
import { MentionBadge } from '@/components/mention-badge'
import { PortalIcon } from '@/components/portal-icon'
import { PortalRail } from '@/components/portal-rail'
import { TitleBar } from '@/components/title-bar'
import { UserHoverCard } from '@/components/user-hover-card'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Kbd,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { ChannelIcon } from '@/portal/channel-icon'
import { ChannelDialog } from '@/portal/channel-dialog'
import { InviteDialog } from '@/portal/invite-dialog'
import { openChannelRow, useWithGuestChannel } from '@/portal/join-channel'
import { MembersPanel } from '@/portal/members-panel'
import { PortalSettingsDialog } from '@/portal/portal-settings'
import { usePortalPerms } from '@/portal/permissions'
import { usePortalUi } from '@/portal/portal-ui'
import { VoiceDropZone, voiceDragProps } from '@/portal/voice-drag'
import { TextChannelView } from '@/portal/text-channel'
import { hideAside, showAside, useAsideTab } from '@/table/aside'
import { sessionWhen } from '@/table/format'
import { NewTableDialog } from '@/table/new-table-dialog'
import { TableView } from '@/table/table-view'
import { VoiceChannelView } from '@/portal/voice-channel'
import { NameAvatar } from '@/room/media-tile'
import { useChat } from '@/room/chat-store'
import { ParticipantMenu } from '@/room/participant-menu'
import { useRoomUi } from '@/room/room-ui'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { usePrefs } from '@/stores/prefs'
import { useNav } from '@/stores/nav'
import { isUnread, unreadMentions, usePortals } from '@/stores/portals'
import { useTableUi } from '@/stores/table-ui'
import { useTables } from '@/stores/tables'

/** A Portal: its channels on the left, the open channel in the middle, members on the right. */
export function PortalScreen({
  portalId,
  channelId,
}: {
  portalId: string
  channelId: string | null
}) {
  const own = usePortals((s) => s.portals.find((p) => p.id === portalId) ?? null)
  const portal = useWithGuestChannel(own)
  const status = usePortals((s) => s.status)
  const membersOpen = usePortalUi((s) => s.membersOpen)

  // Gone (deleted, removed) once the list is known: back to the Portais.
  useEffect(() => {
    if (status === 'ready' && !portal) useNav.getState().goPortals()
  }, [status, portal])

  // No channel chosen (or it was deleted): open the first text channel.
  const channel = portal?.channels.find((c) => c.id === channelId) ?? null
  useEffect(() => {
    if (!portal || channel) return
    const first = portal.channels.find((c) => c.kind === 'text') ?? portal.channels[0]
    if (first) useNav.getState().openPortal(portal.id, first.id)
  }, [portal, channel])

  useEffect(() => {
    void usePortals.getState().loadMembers(portalId)
    void usePortals.getState().refreshVoice(portalId)
  }, [portalId])

  if (!portal) {
    return (
      <div className="flex h-full flex-col">
        <TitleBar />
        <div className="flex min-h-0 flex-1">
          <PortalRail />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <TitleBar account={false} />
      <div className="flex min-h-0 flex-1">
        <PortalRail />
        <Sidebar portal={portal} channelId={channel?.id ?? null} />
        <main className="flex min-w-0 flex-1 flex-col">
          {channel?.kind === 'text' ? (
            <TextChannelView key={channel.id} portal={portal} channel={channel} />
          ) : channel?.kind === 'voice' ? (
            <VoiceChannelView key={channel.id} portal={portal} channel={channel} />
          ) : channel?.kind === 'table' ? (
            <TableView key={channel.id} portal={portal} channel={channel} />
          ) : null}
        </main>
        {membersOpen && channel?.kind === 'text' && <MembersPanel portal={portal} />}
      </div>
      <InviteDialog portal={portal} />
      <PortalSettingsDialog portal={portal} />
      <ChannelDialog portal={own ?? portal} />
      <NewTableDialog portal={portal} />
    </div>
  )
}

function Sidebar({ portal, channelId }: { portal: PortalSummary; channelId: string | null }) {
  const me = useAuth((s) => s.profile?.id)
  const perms = usePortalPerms(portal)
  const canManage = perms.has(P.MANAGE_CHANNELS)
  const canInvite = perms.has(P.CREATE_INVITES)
  const canMove = perms.has(P.MOVE_MEMBERS)
  const canCreateTables = perms.has(P.CREATE_TABLES)
  const voice = usePortals((s) => s.voice)
  const texts = portal.channels.filter((c) => c.kind === 'text')
  const voices = portal.channels.filter((c) => c.kind === 'voice')
  const tables = portal.channels.filter((c) => c.kind === 'table')
  const inVoice = voices.reduce((n, c) => n + (voice[c.id]?.length ?? 0), 0)
  const ui = usePortalUi.getState()

  return (
    <aside
      aria-label="Canais do Portal"
      className="border-border bg-surface flex w-72 shrink-0 flex-col border-r"
    >
      <Menu>
        <MenuTrigger asChild>
          <button
            type="button"
            className="border-border hover:bg-surface-2 flex items-center gap-2.5 border-b p-3 text-left transition-colors"
          >
            <PortalIcon name={portal.name} iconUrl={portal.iconUrl} hue={portal.iconHue} />
            <span className="min-w-0 flex-1">
              <span className="font-display block truncate text-sm font-bold">{portal.name}</span>
              <span className="text-muted block text-xs">
                {portal.memberCount} {portal.memberCount === 1 ? 'membro' : 'membros'}
                {inVoice > 0 && ` · ${inVoice} na voz`}
              </span>
            </span>
            <ChevronDown className="text-muted size-4" />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="w-60">
          {canInvite && (
            <MenuItem onSelect={() => ui.set({ inviteOpen: true })}>
              <UserPlus /> Convidar pessoas
            </MenuItem>
          )}
          {perms.canOpenSettings && (
            <MenuItem onSelect={() => ui.set({ settingsTab: defaultSettingsTab(perms) })}>
              <Settings /> Configurações do Portal
            </MenuItem>
          )}
          {canManage && (
            <MenuItem onSelect={() => ui.set({ channelDialog: { kind: 'text' } })}>
              <Plus /> Criar canal
            </MenuItem>
          )}
          <MenuItem onSelect={() => ui.set({ switcherOpen: true })}>
            <ArrowLeft /> Trocar de Portal
            <span className="ml-auto">
              <Kbd>Ctrl K</Kbd>
            </span>
          </MenuItem>
          {portal.ownerId !== me && (
            <>
              <MenuSeparator />
              <MenuItem className="text-danger" onSelect={() => void leavePortal(portal)}>
                <LogOut /> Sair do Portal
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>

      <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-2 pt-3">
        <Section
          label="Texto"
          onAdd={canManage ? () => ui.set({ channelDialog: { kind: 'text' } }) : undefined}
        >
          {texts.map((c) => (
            <ChannelRow
              key={c.id}
              portal={portal}
              channel={c}
              active={c.id === channelId}
              unread={isUnread(portal, c)}
            />
          ))}
        </Section>
        <Section
          label="Voz"
          onAdd={canManage ? () => ui.set({ channelDialog: { kind: 'voice' } }) : undefined}
          live={inVoice > 0}
        >
          {voices.length === 0 && (
            <p className="text-muted px-2 py-1 text-xs">Nenhum canal de voz.</p>
          )}
          {voices.map((c) => (
            <VoiceDropZone key={c.id} portal={portal} channel={c}>
              <ChannelRow portal={portal} channel={c} active={c.id === channelId} unread={false} />
              <VoicePeople channel={c} people={voice[c.id] ?? NOBODY} canMove={canMove} />
            </VoiceDropZone>
          ))}
        </Section>
        <Section
          label="Mesas"
          onAdd={canCreateTables ? () => ui.set({ newTableOpen: true }) : undefined}
          addLabel="Abrir uma mesa"
          live={tables.some((c) => (voice[c.id]?.length ?? 0) > 0)}
        >
          {tables.length === 0 && !canCreateTables && (
            <p className="text-muted px-2 py-1 text-xs">Nenhuma mesa ainda.</p>
          )}
          {tables.length === 0 && canCreateTables && (
            <button
              type="button"
              onClick={() => ui.set({ newTableOpen: true })}
              className="text-muted hover:text-fg flex items-start gap-2 rounded-lg px-2 py-1 text-left text-xs"
            >
              <Swords className="mt-0.5 size-3.5 shrink-0" />
              Nenhuma mesa ainda. Quando quiserem jogar, abram uma e escolham os sistemas.
            </button>
          )}
          {tables.map((c) => (
            <VoiceDropZone key={c.id} portal={portal} channel={c}>
              <ChannelRow
                portal={portal}
                channel={c}
                active={c.id === channelId}
                unread={isUnread(portal, c)}
                hint={tableHint(c)}
              />
              <VoicePeople channel={c} people={voice[c.id] ?? NOBODY} canMove={canMove} />
            </VoiceDropZone>
          ))}
        </Section>
      </nav>

      <VoicePanel />
    </aside>
  )
}

/** The first settings section the user may open. */
function defaultSettingsTab(perms: ReturnType<typeof usePortalPerms>) {
  if (perms.has(P.MANAGE_PORTAL)) return 'general' as const
  if (perms.has(P.MANAGE_CLASSES)) return 'classes' as const
  if (perms.has(P.KICK_MEMBERS) || perms.has(P.APPROVE_MEMBERS)) return 'members' as const
  if (perms.has(P.BAN_MEMBERS)) return 'bans' as const
  if (perms.has(P.MANAGE_INVITES)) return 'invites' as const
  return 'danger' as const
}

async function leavePortal(portal: PortalSummary) {
  if (
    !window.confirm(`Sair do Portal “${portal.name}”? Você vai precisar de um convite para voltar.`)
  ) {
    return
  }
  try {
    await portalApi.leave(portal.id)
    if (useCall.getState().target?.portalId === portal.id) useCall.getState().leave()
    usePortals.getState().drop(portal.id)
    useNav.getState().goPortals()
    toast(`Você saiu de “${portal.name}”.`)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu para sair do Portal.')
  }
}

function Section({
  label,
  children,
  onAdd,
  addLabel,
  live,
}: {
  label: string
  children: React.ReactNode
  onAdd?: () => void
  addLabel?: string
  live?: boolean
}) {
  const add = addLabel ?? `Criar canal de ${label.toLowerCase()}`
  return (
    <section>
      <div className="flex items-center gap-2 px-2 pb-1">
        <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">{label}</h2>
        {live && (
          <span className="text-success text-[10px] font-semibold tracking-wider">AO VIVO</span>
        )}
        {onAdd && (
          <Tooltip content={add}>
            <button
              type="button"
              onClick={onAdd}
              aria-label={add}
              className="text-muted hover:text-fg ml-auto rounded p-0.5"
            >
              <Plus className="size-3.5" />
            </button>
          </Tooltip>
        )}
      </div>
      <div className="flex flex-col gap-px">{children}</div>
    </section>
  )
}

function ChannelRow({
  portal,
  channel,
  active,
  unread,
  hint,
}: {
  portal: PortalSummary
  channel: PortalChannel
  active: boolean
  unread: boolean
  /** Second line (a mesa's next session). */
  hint?: string | null
}) {
  const isTable = channel.kind === 'table'
  const inCall = useCall((s) => s.target?.channelId === channel.id)
  const mentions = unreadMentions(portal, channel.id)
  const canManage = has(portal.permissions, P.MANAGE_CHANNELS)
  const editPermissions = () =>
    usePortalUi.getState().set({ channelDialog: { channel, tab: 'permissions' } })
  const row = (
    <div
      className={cn(
        'group relative flex items-center rounded-lg transition-colors',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
        unread && !active && 'text-fg font-semibold',
      )}
    >
      {/* New messages: a white mark on the sidebar's edge, like the Portal rail. */}
      {unread && !active && (
        <span
          aria-hidden="true"
          className="bg-fg absolute top-1/2 -left-2 h-2 w-1 -translate-y-1/2 rounded-r-full"
        />
      )}
      <button
        type="button"
        onClick={() => openChannelRow(portal, channel)}
        aria-current={active ? 'page' : undefined}
        title={
          channel.kind === 'voice'
            ? inCall
              ? undefined
              : 'Entrar na voz'
            : isTable && !inCall
              ? 'Sentar à mesa'
              : undefined
        }
        className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm"
      >
        <ChannelIcon channel={channel} className={cn(inCall && 'text-success')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{channel.name}</span>
          {hint && (
            <span className="text-muted block truncate text-[11px] font-normal">{hint}</span>
          )}
        </span>
        {mentions > 0 ? (
          <MentionBadge count={mentions} className="ring-0" />
        ) : (
          unread && !active && <span className="sr-only">Mensagens novas</span>
        )}
      </button>
      {channel.kind === 'voice' && inCall && <CallChatButton portal={portal} channel={channel} />}
      {isTable && inCall && (
        <TableChatButton portal={portal} channel={channel} unread={unread && mentions === 0} />
      )}
      {(canManage || isTable) && (
        <button
          type="button"
          aria-label={`Editar ${channel.name}`}
          title={isTable ? 'Configurar a mesa' : 'Editar canal'}
          onClick={() => {
            if (isTable) {
              useNav.getState().openPortal(portal.id, channel.id)
              usePortalUi.getState().set({ tableSettings: channel.id })
            } else {
              usePortalUi.getState().set({ channelDialog: { channel } })
            }
          }}
          className="text-muted hover:text-fg mr-1 rounded p-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Settings className="size-3.5" />
        </button>
      )}
    </div>
  )
  if (!canManage) return row
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{row}</ContextMenuTrigger>
      <ContextMenuContent>
        {!isTable && (
          <ContextMenuItem
            onSelect={() => usePortalUi.getState().set({ channelDialog: { channel } })}
          >
            <Settings /> Editar canal
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={editPermissions}>
          <Shield /> Permissões {isTable ? 'da mesa' : 'do canal'}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The voice channel's chat, beside its settings like Discord: opens the call's
 * chat in the side panel (or closes it). Only for the call the user is in,
 * since that chat lives in the call; it stays visible while there are unread
 * messages or the chat is open. Mentions of the user show in red, like a
 * text channel's.
 */
function CallChatButton({ portal, channel }: { portal: PortalSummary; channel: PortalChannel }) {
  const viewing = useNav((s) => s.view.name === 'portal' && s.view.channelId === channel.id)
  const open = useRoomUi((s) => viewing && s.panel === 'chat')
  const unread = useChat((s) => s.unread)
  const mentions = useChat((s) => s.mentions)
  const label = open ? 'Fechar o chat' : 'Abrir o chat'
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => {
          if (open) return useRoomUi.getState().setPanel(null)
          useNav.getState().openPortal(portal.id, channel.id)
          useRoomUi.getState().setPanel('chat')
        }}
        className={cn(
          'hover:text-fg relative rounded p-1 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100',
          open ? 'text-fg' : 'text-muted',
          !open && !unread && 'opacity-0',
        )}
      >
        <MessageCircle className="size-3.5" />
        {mentions > 0 && !open ? (
          <MentionBadge
            count={mentions}
            className="absolute -top-1.5 -right-1.5 h-3.5 min-w-3.5 px-0.5 text-[9px] ring-0"
          />
        ) : (
          unread > 0 &&
          !open && (
            <span className="bg-accent text-accent-fg absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-[9px] leading-none font-semibold">
              {unread > 9 ? '9+' : unread}
            </span>
          )
        )}
      </button>
    </Tooltip>
  )
}

/**
 * The mesa's chat, in the same place as a voice channel's: shows it beside the
 * map or closes the panel. Only for the mesa the user is sitting at. Mentions
 * already show on the row; other new messages put a dot here.
 */
function TableChatButton({
  portal,
  channel,
  unread,
}: {
  portal: PortalSummary
  channel: PortalChannel
  unread: boolean
}) {
  const viewing = useNav((s) => s.view.name === 'portal' && s.view.channelId === channel.id)
  const inLobby = useTableUi((s) => !!s.lobbyRoom)
  const tab = useAsideTab(channel.id)
  const open = viewing && !inLobby && tab === 'chat'
  const label = open ? 'Fechar o chat' : 'Abrir o chat'
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={open}
        onClick={() => {
          if (open) return hideAside(channel.id)
          useNav.getState().openPortal(portal.id, channel.id)
          useTableUi.getState().setLobbyRoom(null)
          showAside(channel.id, 'chat')
        }}
        className={cn('hover:text-fg relative rounded p-1', open ? 'text-fg' : 'text-muted')}
      >
        <MessageCircle className="size-3.5" />
        {unread && !open && (
          <span
            className="bg-accent absolute top-0 right-0 size-2 rounded-full"
            aria-label="Mensagens novas"
          />
        )}
      </button>
    </Tooltip>
  )
}

const NOBODY: VoiceParticipant[] = []
const NO_TAGS = new Map<string, TableTag>()

/**
 * Who is in a voice channel or mesa, under it. The call the user is in shows
 * LiveKit's participants, with who is speaking measured here (call/speaking.ts);
 * the others show what the server last told (microphone, camera and screen).
 */
function VoicePeople({
  channel,
  people,
  canMove,
}: {
  channel: PortalChannel
  people: VoiceParticipant[]
  /** The user may drag people to another voice channel. */
  canMove: boolean
}) {
  const state = useCall((s) =>
    s.target?.channelId === channel.id
      ? s.status.state
      : s.target || s.left === channel.id
        ? 'elsewhere'
        : 'none',
  )
  const profile = useAuth((s) => s.profile)
  const joinWithMic = usePrefs((s) => s.joinWithMic)
  const deafened = usePrefs((s) => s.deafened)
  const members = useTables((s) => s.details[channel.id]?.members)
  const tags = useMemo(
    () => (members ? new Map(members.map((m) => [m.userId, m.tag])) : NO_TAGS),
    [members],
  )
  if (state === 'connected')
    return <LiveVoicePeople channel={channel} tags={tags} canMove={canMove} />

  // The server's list lags behind a join, a switch or a leave: while
  // connecting, the user is already shown here (as they will join), and no
  // longer in the channel they are leaving or just left.
  const others = profile ? people.filter((p) => p.identity !== profile.id) : people
  const self: VoiceParticipant | null =
    state === 'connecting' && profile
      ? {
          identity: profile.id,
          name: profile.nickname,
          avatarUrl: profile.avatarUrl,
          muted: deafened || !joinWithMic,
          deafened,
          camera: false,
          screen: false,
        }
      : null
  const list = self ? [self, ...others] : state === 'elsewhere' ? others : people
  return (
    <PeopleList
      channel={channel}
      people={list.map((p) => ({ ...p, speaking: false }))}
      tags={tags}
      canMove={canMove}
    />
  )
}

interface PeopleProps {
  channel: PortalChannel
  tags: Map<string, TableTag>
  canMove: boolean
}

function LiveVoicePeople({ channel, tags, canMove }: PeopleProps) {
  const participants = useParticipants()
  const speaking = useSpeakingIds()
  const people = participants.map((p) => ({
    identity: p.identity,
    name: p.name || p.identity.slice(0, 8),
    avatarUrl: parseParticipantMeta(p.metadata)?.avatarUrl ?? null,
    muted: !p.isMicrophoneEnabled,
    deafened: p.attributes[ATTR_DEAFENED] === '1',
    camera: p.isCameraEnabled,
    screen: p.isScreenShareEnabled,
    speaking: speaking.has(p.identity),
  }))
  return <PeopleList channel={channel} people={people} tags={tags} canMove={canMove} />
}

type VoiceRow = VoiceParticipant & { speaking: boolean }
const TAG_ORDER: Record<TableTag, number> = { mestre: 0, jogador: 1, espectador: 2 }

/**
 * Right-click on someone: their volume and a mute, just for this computer, and
 * moderation for those who may. With Mover membros, dragging moves them.
 */
function PeopleList({ channel, people, tags, canMove }: PeopleProps & { people: VoiceRow[] }) {
  const me = useAuth((s) => s.profile?.id)
  const peerAudio = usePrefs((s) => s.peerAudio)
  if (!people.length) return null
  // At a mesa: the Mestre first, then the players, then who is watching.
  const rows = tags.size
    ? [...people].sort(
        (a, b) =>
          TAG_ORDER[tags.get(a.identity) ?? 'espectador'] -
          TAG_ORDER[tags.get(b.identity) ?? 'espectador'],
      )
    : people
  return (
    <ul className="mb-1 ml-5 flex flex-col gap-px" aria-label="Na voz">
      {rows.map((p) => {
        const tag = tags.get(p.identity)
        return (
          <ParticipantMenu
            key={p.identity}
            identity={p.identity}
            name={p.name}
            self={p.identity === me}
            place={{ portalId: channel.portalId, channelId: channel.id }}
          >
            <UserHoverCard userId={p.identity}>
              <li
                {...(canMove && voiceDragProps(channel.portalId, channel.id, p.identity))}
                className={cn(
                  'data-[state=open]:bg-surface-2 flex items-center gap-2 rounded-md px-2 py-1 text-[13px]',
                  p.speaking ? 'text-fg' : 'text-muted',
                )}
              >
                <NameAvatar
                  seed={p.identity}
                  name={p.name}
                  size="xs"
                  src={p.avatarUrl ?? undefined}
                  speaking={p.speaking}
                />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {tag === 'mestre' && (
                  <Crown className="text-warning size-3.5 shrink-0" aria-label="Mestre" />
                )}
                {peerAudio[p.identity]?.muted && (
                  <VolumeX
                    className="text-danger size-3.5 shrink-0"
                    aria-label="Áudio silenciado para você"
                  />
                )}
                {p.screen && (
                  <span className="bg-danger rounded px-1 text-[9px] leading-4 font-bold tracking-wider text-white">
                    AO VIVO
                  </span>
                )}
                {p.camera && <Video className="size-3.5 shrink-0" aria-label="Câmera ligada" />}
                {p.deafened ? (
                  <HeadphoneOff
                    className="text-danger size-3.5 shrink-0"
                    aria-label="Ensurdecido"
                  />
                ) : tag === 'espectador' ? (
                  <Eye className="size-3.5 shrink-0" aria-label="Assistindo" />
                ) : (
                  p.muted && (
                    <MicOff
                      className="text-danger size-3.5 shrink-0"
                      aria-label="Microfone desligado"
                    />
                  )
                )}
              </li>
            </UserHoverCard>
          </ParticipantMenu>
        )
      })}
    </ul>
  )
}

/** The next session: "sex, 28 nov · 20h · 4 vão". */
function tableHint(channel: PortalChannel): string | null {
  const t = channel.table
  if (!t) return null
  if (!t.nextSessionAt) return null
  const going = t.going ? ` · ${t.going} ${t.going === 1 ? 'vai' : 'vão'}` : ''
  return sessionWhen(t.nextSessionAt) + going
}
