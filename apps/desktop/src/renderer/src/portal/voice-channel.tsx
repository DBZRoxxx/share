import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary, VoiceParticipant } from '@share/shared/portal'
import { Loader2, RotateCw, WifiOff } from 'lucide-react'
import { InCall } from '@/call/in-call'
import { Button } from '@/components/ui/button'
import { UserHoverCard } from '@/components/user-hover-card'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useCall, type CallTarget } from '@/stores/call'
import { usePortals } from '@/stores/portals'
import { ChannelIcon } from './channel-icon'

const NOBODY: VoiceParticipant[] = []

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
    return <InCall label={channel.name} liveChannelId={channel.id} />
  }
  if (here && status.state === 'connecting') return <Connecting channel={channel} />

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

function JoinVoice({
  portal,
  channel,
  elsewhere,
}: {
  portal: PortalSummary
  channel: PortalChannel
  elsewhere: CallTarget | null
}) {
  const all = usePortals((s) => s.voice[channel.id] ?? NOBODY)
  const myId = useAuth((s) => s.profile?.id)
  // Not in this channel (elsewhere, or just left): the server may still list the user.
  const people = all.filter((p) => p.identity !== myId)
  const join = () => {
    if (!channel.roomId) return
    useCall.getState().join({
      portalId: portal.id,
      channelId: channel.id,
      roomId: channel.roomId,
      name: channel.name,
      kind: 'portal',
      place: portal.name,
    })
  }
  return (
    <Centered>
      <span className="bg-surface-2 text-accent flex size-16 items-center justify-center rounded-2xl">
        <ChannelIcon channel={channel} className="size-8" />
      </span>
      <div>
        <h1 className="font-display text-2xl font-bold">{channel.name}</h1>
        {channel.topic && <p className="text-muted mt-1 text-sm">{channel.topic}</p>}
      </div>
      {people.length > 0 ? (
        <div className="flex flex-col items-center gap-2">
          <div className="flex -space-x-2">
            {people.slice(0, 8).map((p) => (
              <UserHoverCard key={p.identity} userId={p.identity} side="bottom" align="center">
                <span className="ring-bg rounded-full ring-2">
                  <NameAvatar seed={p.identity} name={p.name} size="sm" src={p.avatarUrl} />
                </span>
              </UserHoverCard>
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
      {has(channel.permissions, P.CONNECT) ? (
        <Button variant="primary" size="lg" onClick={join}>
          {elsewhere ? 'Trocar para esta voz' : 'Entrar na voz'}
        </Button>
      ) : (
        <p className="text-muted text-sm">Você não tem permissão para entrar neste canal.</p>
      )}
      {elsewhere && (
        <p className="text-muted text-xs">
          Você sai de {elsewhere.name} ({elsewhere.place}).
        </p>
      )}
    </Centered>
  )
}

/**
 * Right after the click, before LiveKit answers: the user is already shown in
 * the channel, beside who is there, while it connects.
 */
function Connecting({ channel }: { channel: PortalChannel }) {
  const profile = useAuth((s) => s.profile)
  const people = usePortals((s) => s.voice[channel.id] ?? NOBODY)
  const others = people.filter((p) => p.identity !== profile?.id)
  return (
    <Centered>
      <div className="flex flex-wrap justify-center gap-4">
        {profile && (
          <PersonTile id={profile.id} name={profile.nickname} src={profile.avatarUrl} self />
        )}
        {others.slice(0, 11).map((p) => (
          <PersonTile key={p.identity} id={p.identity} name={p.name} src={p.avatarUrl} />
        ))}
      </div>
      <p className="text-muted flex items-center gap-2 text-sm">
        <Loader2 className="text-warning size-4 animate-spin" /> Conectando ao canal…
      </p>
    </Centered>
  )
}

function PersonTile({
  id,
  name,
  src,
  self,
}: {
  id: string
  name: string
  src: string | null
  self?: boolean
}) {
  return (
    <div className="bg-surface-2 animate-scale-in flex w-40 flex-col items-center gap-2 rounded-xl px-3 py-5">
      <NameAvatar seed={id} name={name} size="md" src={src} />
      <span className="max-w-full truncate text-sm font-medium">
        {name}
        {self && <span className="text-muted font-normal"> (você)</span>}
      </span>
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      {children}
    </div>
  )
}
