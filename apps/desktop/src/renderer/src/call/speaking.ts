import {
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
  type Room,
} from 'livekit-client'
import { useEffect } from 'react'
import { create } from 'zustand'
import { useMic } from '@/audio/mic-state'
import { peerGain } from '@/stores/peer-audio'
import { usePrefs } from '@/stores/prefs'

/**
 * Who is speaking right now, measured here from the audio itself. LiveKit's
 * `isSpeaking` comes from the server, which smooths it over about a second, so
 * the ring around an avatar lit up and went out late.
 */
const useSpeakingStore = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }))

export function useSpeaking(identity: string): boolean {
  return useSpeakingStore((s) => s.ids.has(identity))
}

export function useSpeakingIds(): ReadonlySet<string> {
  return useSpeakingStore((s) => s.ids)
}

/** How often the levels are read. */
const TICK_MS = 50
/** A remote voice louder than this (RMS, dBFS) is speaking. Senders gate their mic, so silence is near zero. */
const THRESHOLD_DB = -50
/** Keeps the ring on between syllables. */
const HOLD_MS = 300

interface Meter {
  source: MediaStreamAudioSourceNode
  analyser: AnalyserNode
  lastLoud: number
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

/**
 * While connected: meters every remote microphone, and takes the local user's
 * from the mic chain's gate (what is actually being sent). Only voices the
 * user hears light up: none while deafened, nor people silenced for them.
 */
export function useSpeakingWatcher(room: Room) {
  useEffect(() => {
    const context = new AudioContext()
    void context.resume().catch(() => undefined)
    const meters = new Map<string, Meter>()
    const samples = new Float32Array(1024)

    const remove = (identity: string) => {
      meters.get(identity)?.source.disconnect()
      meters.delete(identity)
    }
    const add = (track: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (pub.source !== Track.Source.Microphone || track.kind !== Track.Kind.Audio) return
      remove(p.identity)
      const source = context.createMediaStreamSource(new MediaStream([track.mediaStreamTrack]))
      const analyser = context.createAnalyser()
      analyser.fftSize = samples.length
      source.connect(analyser)
      meters.set(p.identity, { source, analyser, lastLoud: 0 })
    }
    const unsubscribed = (_: RemoteTrack, pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (pub.source === Track.Source.Microphone) remove(p.identity)
    }
    const left = (p: RemoteParticipant) => remove(p.identity)

    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.audioTrackPublications.values()) {
        if (pub.track) add(pub.track, pub, p)
      }
    }
    room
      .on(RoomEvent.TrackSubscribed, add)
      .on(RoomEvent.TrackUnsubscribed, unsubscribed)
      .on(RoomEvent.ParticipantDisconnected, left)

    const tick = () => {
      const now = performance.now()
      const next = new Set<string>()
      const { deafened, peerAudio } = usePrefs.getState()
      for (const [identity, meter] of meters) {
        if (deafened || peerGain(peerAudio[identity]) === 0) {
          // Not heard: no ring, and none left over when it's undone.
          meter.lastLoud = 0
          continue
        }
        meter.analyser.getFloatTimeDomainData(samples)
        let sum = 0
        for (const v of samples) sum += v * v
        const db = 10 * Math.log10(sum / samples.length + 1e-12)
        if (db > THRESHOLD_DB) meter.lastLoud = now
        if (now - meter.lastLoud < HOLD_MS) next.add(identity)
      }
      const mic = useMic.getState()
      if (!mic.testing && mic.level?.open && room.localParticipant.isMicrophoneEnabled) {
        next.add(room.localParticipant.identity)
      }
      if (!sameSet(useSpeakingStore.getState().ids, next)) useSpeakingStore.setState({ ids: next })
    }
    const timer = setInterval(tick, TICK_MS)

    return () => {
      clearInterval(timer)
      room
        .off(RoomEvent.TrackSubscribed, add)
        .off(RoomEvent.TrackUnsubscribed, unsubscribed)
        .off(RoomEvent.ParticipantDisconnected, left)
      for (const identity of [...meters.keys()]) remove(identity)
      void context.close()
      useSpeakingStore.setState({ ids: new Set() })
    }
  }, [room])
}
