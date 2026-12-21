import { useRoomContext, useTracks } from '@livekit/components-react'
import { sameVoiceGroup } from '@share/shared/table'
import { Track, type RemoteAudioTrack } from 'livekit-client'
import { useEffect, useRef } from 'react'
import { useIsolatedIds } from '@/stores/isolation'
import { peerGain } from '@/stores/peer-audio'
import { usePrefs } from '@/stores/prefs'
import { tileKey } from './room-ui'

/**
 * Plays every remote microphone and screen-share audio track. A microphone
 * plays at that person's volume (their right-click menu, up to 200%), a
 * shared screen's audio at the volume last set on that person's screen tile;
 * both times the output volume.
 * Deafened, nothing plays. At a mesa where the Mestre muted Jogadores, only
 * this person's own group plays (see `useTableIsolation`).
 */
export function AudioRenderer() {
  const me = useRoomContext().localParticipant.identity
  const isolated = useIsolatedIds()
  const refs = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], {
    onlySubscribed: true,
  }).filter(
    (ref) => !ref.participant.isLocal && sameVoiceGroup(me, ref.participant.identity, isolated),
  )
  const peerAudio = usePrefs((s) => s.peerAudio)
  const screenAudio = usePrefs((s) => s.screenAudio)
  const output = usePrefs((s) => s.audio.outputVolume)
  const deafened = usePrefs((s) => s.deafened)

  return (
    <div hidden>
      {refs.map((ref) => {
        const key = tileKey(ref.participant, ref.source)
        const track = ref.publication.track as RemoteAudioTrack | undefined
        const gain = peerGain(
          (ref.source === Track.Source.Microphone ? peerAudio : screenAudio)[
            ref.participant.identity
          ],
        )
        return track ? (
          <RemoteAudio key={key} track={track} volume={deafened ? 0 : gain * output} />
        ) : null
      })}
    </div>
  )
}

function RemoteAudio({ track, volume }: { track: RemoteAudioTrack; volume: number }) {
  const ref = useRef<HTMLAudioElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    track.attach(el)
    return () => {
      track.detach(el)
    }
  }, [track])

  useEffect(() => {
    track.setVolume(volume)
  }, [track, volume])

  return <audio ref={ref} autoPlay />
}
