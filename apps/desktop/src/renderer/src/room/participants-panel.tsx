import { useIsSpeaking, useParticipants } from '@livekit/components-react'
import { Track, type Participant } from 'livekit-client'
import { Camera, HeadphoneOff, UserPlus, Mic, MicOff, MonitorUp, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usePrefs } from '@/stores/prefs'
import { Avatar, displayName, useDeafened, useMicMuted } from './media-tile'
import { ParticipantMenu } from './participant-menu'

/** People tab of the side panel. */
/** Splits the people list into sections: each person's section label, in display order. */
export interface PeopleGroups {
  order: string[]
  of: (participant: Participant) => string
}

export function ParticipantsPanel({
  onInvite,
  groupOf,
}: {
  onInvite?: () => void
  groupOf?: PeopleGroups
}) {
  const participants = useParticipants()

  const sorted = [...participants].sort((a, b) => {
    if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1
    return displayName(a).localeCompare(displayName(b), 'pt-BR')
  })
  const sections = groupOf
    ? groupOf.order
        .map((label) => ({ label, people: sorted.filter((p) => groupOf.of(p) === label) }))
        .filter((s) => s.people.length > 0)
    : [{ label: '', people: sorted }]

  return (
    <>
      <div className="flex-1 overflow-y-auto px-2 pt-1">
        {sections.map((section) => (
          <section key={section.label || 'all'} aria-label={section.label || 'Pessoas na voz'}>
            {section.label && (
              <h3 className="text-muted px-2 pt-3 pb-1 text-[11px] font-semibold tracking-widest uppercase">
                {section.label} — {section.people.length}
              </h3>
            )}
            <ul>
              {section.people.map((p) => (
                <ParticipantRow key={p.identity} participant={p} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {onInvite && (
        <div className="border-border border-t p-3">
          <Button variant="secondary" className="w-full" onClick={onInvite}>
            <UserPlus /> Convidar pessoas
          </Button>
        </div>
      )}
    </>
  )
}

function ParticipantRow({ participant }: { participant: Participant }) {
  const speaking = useIsSpeaking(participant)
  const silencedForMe = usePrefs((s) => !!s.peerAudio[participant.identity]?.muted)
  const name = displayName(participant)

  const screen = participant.getTrackPublication(Track.Source.ScreenShare)
  const camera = participant.getTrackPublication(Track.Source.Camera)
  const micOn = !useMicMuted(participant)
  const deafened = useDeafened(participant)

  return (
    <ParticipantMenu participant={participant} name={name}>
      <li className="hover:bg-surface-2 data-[state=open]:bg-surface-2 rounded-xl px-2 py-2">
        <div className="flex items-center gap-3">
          <Avatar participant={participant} size="sm" speaking={speaking} />
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
              <span className="truncate">
                {name}
                {participant.isLocal && <span className="text-muted font-normal"> (você)</span>}
              </span>
              {deafened ? (
                <Tooltip content="Ensurdecido">
                  <HeadphoneOff
                    className="text-danger size-3.5 shrink-0"
                    aria-label="Ensurdecido"
                  />
                </Tooltip>
              ) : (
                !micOn && (
                  <Tooltip content="Microfone desligado">
                    <MicOff
                      className="text-danger size-3.5 shrink-0"
                      aria-label="Microfone desligado"
                    />
                  </Tooltip>
                )
              )}
            </p>
            {screen && <p className="text-accent text-xs">Compartilhando a tela</p>}
          </div>
          <div className="text-muted flex items-center gap-1.5 [&_svg]:size-4">
            {silencedForMe && (
              <Tooltip content="Áudio silenciado para você">
                <VolumeX className="text-danger" aria-label="Áudio silenciado para você" />
              </Tooltip>
            )}
            {screen && (
              <Tooltip content="Compartilhando tela">
                <MonitorUp className="text-accent" aria-label="Compartilhando tela" />
              </Tooltip>
            )}
            {camera && !camera.isMuted && (
              <Tooltip content="Câmera ligada">
                <Camera aria-label="Câmera ligada" />
              </Tooltip>
            )}
            {micOn && (
              <Mic className={cn(speaking && 'text-success')} aria-label="Microfone ligado" />
            )}
          </div>
        </div>
      </li>
    </ParticipantMenu>
  )
}
