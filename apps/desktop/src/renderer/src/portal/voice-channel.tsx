import { useRoomContext } from '@livekit/components-react'
import type { PortalChannel, PortalSummary, VoiceParticipant } from '@share/shared/portal'
import { Loader2, RotateCw, Volume2, WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ControlBar } from '@/room/control-bar'
import { NameAvatar } from '@/room/media-tile'
import { SidePanel } from '@/room/side-panel'
import { Stage } from '@/room/stage'
import { useRoomChatBackend } from '@/room/use-chat'
import { useCall, type CallTarget } from '@/stores/call'
import { usePortals } from '@/stores/portals'
import { usePortalUi } from './portal-ui'

const NOBODY: VoiceParticipant[] = []
const invite = () => usePortalUi.getState().set({ inviteOpen: true })

/** A voice channel: join it, or the call itself when the user is in it. */
export function VoiceChannelView({
  portal,
  channel,
}: {
  portal: PortalSummary
  channel: PortalChannel
}) {
  const target = useCall((s) => s.target)
  const status = useCall((s) => s.status)
  const here = target?.channelId === channel.id

  if (here && status.state === 'connected') {
    return <InCall channel={channel} controller={status.controller} />
  }
  if (here && status.state === 'connecting') {
    return (
      <Centered>
        <Loader2 className="text-accent size-8 animate-spin" />
        <p className="text-muted">Entrando em {channel.name}…</p>
      </Centered>
    )
  }
  if (here && (status.state === 'error' || status.state === 'disconnected')) {
    return (
      <Centered>
        <WifiOff className="text-danger size-10" />
        <div>
          <h1 className="text-xl font-semibold">
            {status.state === 'error' ? 'Não deu para entrar na voz' : 'Você saiu da voz'}
          </h1>
          <p className="text-muted mt-1 max-w-md text-sm">{status.message}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => useCall.getState().leave()}>
            Fechar
          </Button>
          <Button variant="primary" onClick={() => useCall.getState().retry()}>
            <RotateCw /> Tentar de novo
          </Button>
        </div>
      </Centered>
    )
  }
  return <JoinVoice portal={portal} channel={channel} elsewhere={target} />
}

function InCall({
  channel,
  controller,
}: {
  channel: PortalChannel
  controller: Extract<
    ReturnType<typeof useCall.getState>['status'],
    { state: 'connected' }
  >['controller']
}) {
  const room = useRoomContext()
  const roomId = useCall((s) => s.target?.roomId ?? '')
  const reconnecting = useCall((s) => s.reconnecting)
  const chat = useRoomChatBackend(room, roomId, channel.name)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {reconnecting && (
        <div
          className="bg-warning/15 text-warning flex items-center justify-center gap-2 py-1.5 text-sm"
          role="status"
        >
          <Loader2 className="size-4 animate-spin" /> Conexão instável — reconectando…
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Stage onInvite={invite} />
        <SidePanel onInvite={invite} chat={chat} />
      </div>
      <ControlBar controller={controller} onLeave={() => useCall.getState().leave()} />
    </div>
  )
}

function JoinVoice({
  portal,
  channel,
  elsewhere,
}: {
  portal: PortalSummary
  channel: PortalChannel
  elsewhere: CallTarget | null
}) {
  const people = usePortals((s) => s.voice[channel.id] ?? NOBODY)
  const join = () => {
    if (!channel.roomId) return
    useCall.getState().join({
      portalId: portal.id,
      channelId: channel.id,
      roomId: channel.roomId,
      name: channel.name,
      portalName: portal.name,
    })
  }
  return (
    <Centered>
      <span className="bg-surface-2 text-accent flex size-16 items-center justify-center rounded-2xl">
        <Volume2 className="size-8" />
      </span>
      <div>
        <h1 className="font-display text-2xl font-bold">{channel.name}</h1>
        {channel.topic && <p className="text-muted mt-1 text-sm">{channel.topic}</p>}
      </div>
      {people.length > 0 ? (
        <div className="flex flex-col items-center gap-2">
          <div className="flex -space-x-2">
            {people.slice(0, 8).map((p) => (
              <span key={p.identity} className="ring-bg rounded-full ring-2">
                <NameAvatar seed={p.identity} name={p.name} size="sm" src={p.avatarUrl} />
              </span>
            ))}
          </div>
          <p className="text-muted text-sm">
            {people.length === 1
              ? `${people[0]!.name} está aqui`
              : `${people.length} pessoas estão aqui`}
          </p>
        </div>
      ) : (
        <p className="text-muted text-sm">Ninguém na voz ainda.</p>
      )}
      <Button variant="primary" size="lg" onClick={join}>
        {elsewhere ? 'Trocar para esta voz' : 'Entrar na voz'}
      </Button>
      {elsewhere && (
        <p className="text-muted text-xs">
          Você sai de {elsewhere.name} ({elsewhere.portalName}).
        </p>
      )}
    </Centered>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      {children}
    </div>
  )
}
