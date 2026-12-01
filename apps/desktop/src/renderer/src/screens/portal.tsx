import type { PortalChannel, PortalSummary, VoiceParticipant } from '@share/shared/portal'
import { ATTR_DEAFENED, parseParticipantMeta } from '@share/shared'
import type { TableTag } from '@share/shared/table'
import {
  ArrowLeft,
  ChevronDown,
  Crown,
  Eye,
  Hash,
  HeadphoneOff,
  Headphones,
  LogOut,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  Settings,
  Swords,
  UserPlus,
  Video,
  Volume2,
} from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { useParticipants } from '@livekit/components-react'
import { toast } from 'sonner'
import { PortalIcon } from '@/components/portal-icon'
import { TitleBar } from '@/components/title-bar'
import {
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
import { ChannelDialog } from '@/portal/channel-dialog'
import { InviteDialog } from '@/portal/invite-dialog'
import { MembersPanel } from '@/portal/members-panel'
import { PortalSettingsDialog } from '@/portal/portal-settings'
import { usePortalUi } from '@/portal/portal-ui'
import { TextChannelView } from '@/portal/text-channel'
import { sessionWhen } from '@/table/format'
import { NewTableDialog } from '@/table/new-table-dialog'
import { TableView } from '@/table/table-view'
import { VoiceChannelView } from '@/portal/voice-channel'
import { NameAvatar } from '@/room/media-tile'
import { useMediaToggles } from '@/room/control-bar'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { goToCall, useNav } from '@/stores/nav'
import { isUnread, usePortals } from '@/stores/portals'
import { useTables } from '@/stores/tables'

/** A Portal: its channels on the left, the open channel in the middle, members on the right. */
export function PortalScreen({
  portalId,
  channelId,
}: {
  portalId: string
  channelId: string | null
}) {
  const portal = usePortals((s) => s.portals.find((p) => p.id === portalId) ?? null)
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
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <button
          type="button"
          onClick={() => useNav.getState().goPortals()}
          className="no-drag text-muted hover:bg-surface-2 hover:text-fg flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium"
        >
          <ArrowLeft className="size-3.5" /> Portais
        </button>
      </TitleBar>
      <div className="flex min-h-0 flex-1">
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
      <ChannelDialog portal={portal} />
      <NewTableDialog portal={portal} />
    </div>
  )
}

function Sidebar({ portal, channelId }: { portal: PortalSummary; channelId: string | null }) {
  const me = useAuth((s) => s.profile?.id)
  const isAdmin = portal.role === 'admin'
  const canInvite = isAdmin || portal.invitePolicy === 'members'
  const voice = usePortals((s) => s.voice)
  const texts = portal.channels.filter((c) => c.kind === 'text')
  const voices = portal.channels.filter((c) => c.kind === 'voice')
  const tables = portal.channels.filter((c) => c.kind === 'table')
  const inVoice = voices.reduce((n, c) => n + (voice[c.id]?.length ?? 0), 0)
  const ui = usePortalUi.getState()

  return (
    <aside
      aria-label="Canais do Portal"
      className="border-border bg-surface flex w-64 shrink-0 flex-col border-r"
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
          {isAdmin && (
            <MenuItem onSelect={() => ui.set({ settingsTab: 'general' })}>
              <Settings /> Configurações do Portal
            </MenuItem>
          )}
          {isAdmin && (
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
          onAdd={isAdmin ? () => ui.set({ channelDialog: { kind: 'text' } }) : undefined}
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
          onAdd={isAdmin ? () => ui.set({ channelDialog: { kind: 'voice' } }) : undefined}
          live={inVoice > 0}
        >
          {voices.length === 0 && (
            <p className="text-muted px-2 py-1 text-xs">Nenhum canal de voz.</p>
          )}
          {voices.map((c) => (
            <div key={c.id}>
              <ChannelRow portal={portal} channel={c} active={c.id === channelId} unread={false} />
              <VoicePeople channel={c} people={voice[c.id] ?? NOBODY} />
            </div>
          ))}
        </Section>
        <Section
          label="Mesas"
          onAdd={() => ui.set({ newTableOpen: true })}
          addLabel="Abrir uma mesa"
          live={tables.some((c) => (voice[c.id]?.length ?? 0) > 0)}
        >
          {tables.length === 0 && (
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
            <div key={c.id}>
              <ChannelRow
                portal={portal}
                channel={c}
                active={c.id === channelId}
                unread={isUnread(portal, c)}
                hint={tableHint(c)}
              />
              <VoicePeople channel={c} people={voice[c.id] ?? NOBODY} />
            </div>
          ))}
        </Section>
      </nav>

      <CallBar />
    </aside>
  )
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
  const Icon = channel.kind === 'text' ? Hash : channel.kind === 'table' ? Swords : Volume2
  const isTable = channel.kind === 'table'
  const inCall = useCall((s) => s.target?.channelId === channel.id)
  return (
    <div
      className={cn(
        'group flex items-center rounded-lg transition-colors',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
        unread && !active && 'text-fg font-semibold',
      )}
    >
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
        <Icon className={cn('size-4 shrink-0', inCall && 'text-success')} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{channel.name}</span>
          {hint && (
            <span className="text-muted block truncate text-[11px] font-normal">{hint}</span>
          )}
        </span>
        {unread && !active && <span className="bg-fg size-1.5 rounded-full" aria-label="Novas" />}
      </button>
      {(portal.role === 'admin' || isTable) && (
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
}

const NOBODY: VoiceParticipant[] = []
const NO_TAGS = new Map<string, TableTag>()

/**
 * Like Discord: clicking a voice channel or a mesa opens it and joins the call
 * right away (switching from any other call). Text channels just open.
 */
function openChannelRow(portal: PortalSummary, channel: PortalChannel) {
  useNav.getState().openPortal(portal.id, channel.id)
  if (channel.kind === 'text' || !channel.roomId) return
  useCall.getState().join({
    kind: 'portal',
    portalId: portal.id,
    channelId: channel.id,
    roomId: channel.roomId,
    name: channel.name,
    place: portal.name,
    ...(channel.kind === 'table' && { channelKind: 'table' as const }),
  })
}

/**
 * Who is in a voice channel or mesa, under it. The call the user is in shows
 * LiveKit's own state (who is speaking, right now); the others show what the
 * server last told (microphone, camera and screen).
 */
function VoicePeople({ channel, people }: { channel: PortalChannel; people: VoiceParticipant[] }) {
  const live = useCall((s) => s.target?.channelId === channel.id && s.status.state === 'connected')
  const members = useTables((s) => s.details[channel.id]?.members)
  const tags = useMemo(
    () => (members ? new Map(members.map((m) => [m.userId, m.tag])) : NO_TAGS),
    [members],
  )
  if (live) return <LiveVoicePeople tags={tags} />
  return <PeopleList people={people.map((p) => ({ ...p, speaking: false }))} tags={tags} />
}

function LiveVoicePeople({ tags }: { tags: Map<string, TableTag> }) {
  const participants = useParticipants()
  const people = participants.map((p) => ({
    identity: p.identity,
    name: p.name || p.identity.slice(0, 8),
    avatarUrl: parseParticipantMeta(p.metadata)?.avatarUrl ?? null,
    muted: !p.isMicrophoneEnabled,
    deafened: p.attributes[ATTR_DEAFENED] === '1',
    camera: p.isCameraEnabled,
    screen: p.isScreenShareEnabled,
    speaking: p.isSpeaking,
  }))
  return <PeopleList people={people} tags={tags} />
}

type VoiceRow = VoiceParticipant & { speaking: boolean }
const TAG_ORDER: Record<TableTag, number> = { mestre: 0, jogador: 1, espectador: 2 }

function PeopleList({ people, tags }: { people: VoiceRow[]; tags: Map<string, TableTag> }) {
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
          <li
            key={p.identity}
            className={cn(
              'flex items-center gap-2 rounded-md px-2 py-1 text-[13px]',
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
            {p.screen && (
              <span className="bg-danger rounded px-1 text-[9px] leading-4 font-bold tracking-wider text-white">
                AO VIVO
              </span>
            )}
            {p.camera && <Video className="size-3.5 shrink-0" aria-label="Câmera ligada" />}
            {p.deafened ? (
              <HeadphoneOff className="text-danger size-3.5 shrink-0" aria-label="Ensurdecido" />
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
        )
      })}
    </ul>
  )
}

/** "Na voz: Saguão" with mic and leave, wherever the user is in the Portal. */
function CallBar() {
  const target = useCall((s) => s.target)
  const state = useCall((s) => s.status.state)
  if (!target) return null
  return (
    <div className="border-border bg-surface-2/60 flex items-center gap-2 border-t p-2">
      <button
        type="button"
        onClick={() => goToCall(target)}
        className="min-w-0 flex-1 rounded-lg px-1 text-left"
      >
        <span
          className={cn(
            'block text-xs font-semibold',
            state === 'connected'
              ? 'text-success'
              : state === 'connecting'
                ? 'text-warning'
                : 'text-danger',
          )}
        >
          {state === 'connected'
            ? 'Na voz'
            : state === 'connecting'
              ? 'Conectando…'
              : 'Fora da voz'}
        </span>
        <span className="text-muted block truncate text-xs">
          {target.name} · {target.place}
        </span>
      </button>
      {state === 'connected' && (
        <>
          <MicToggle />
          <DeafenToggle />
        </>
      )}
      <Tooltip content="Sair da voz">
        <button
          type="button"
          aria-label="Sair da voz"
          onClick={() => useCall.getState().leave()}
          className="text-muted hover:bg-danger/20 hover:text-danger rounded-lg p-1.5"
        >
          <PhoneOff className="size-4" />
        </button>
      </Tooltip>
    </div>
  )
}

function MicToggle() {
  const { isMicrophoneEnabled, toggleMic, busy } = useMediaToggles()
  const label = isMicrophoneEnabled ? 'Desligar microfone' : 'Ligar microfone'
  return (
    <Tooltip content={label} shortcut="Ctrl+Shift+M">
      <button
        type="button"
        aria-label={label}
        aria-pressed={!isMicrophoneEnabled}
        disabled={!!busy}
        onClick={() => void toggleMic()}
        className={cn(
          'rounded-lg p-1.5 disabled:opacity-60',
          isMicrophoneEnabled
            ? 'text-muted hover:bg-surface-3 hover:text-fg'
            : 'bg-danger/20 text-danger',
        )}
      >
        {isMicrophoneEnabled ? <Mic className="size-4" /> : <MicOff className="size-4" />}
      </button>
    </Tooltip>
  )
}

function DeafenToggle() {
  const { deafened, toggleDeafen, busy } = useMediaToggles()
  const label = deafened ? 'Desativar ensurdecer' : 'Ensurdecer'
  return (
    <Tooltip content={label} shortcut="Ctrl+Shift+D">
      <button
        type="button"
        aria-label={label}
        aria-pressed={deafened}
        disabled={!!busy}
        onClick={() => void toggleDeafen()}
        className={cn(
          'rounded-lg p-1.5 disabled:opacity-60',
          deafened ? 'bg-danger/20 text-danger' : 'text-muted hover:bg-surface-3 hover:text-fg',
        )}
      >
        {deafened ? <HeadphoneOff className="size-4" /> : <Headphones className="size-4" />}
      </button>
    </Tooltip>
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
