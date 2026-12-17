import { STREAM_PREVIEW_EVERY_MS, STREAM_PREVIEW_WIDTH } from '@share/shared/portal'
import { RoomEvent, Track, type Room } from 'livekit-client'
import { useEffect } from 'react'
import { portalApi } from '@/lib/portal-api'
import { toWebp } from '@/lib/webp'
import type { CallTarget } from '@/stores/call'

/** The first frame waits for the capture to settle (the picker closing, the window coming up). */
const FIRST_FRAME_MS = 1500

/**
 * While the user shares their screen in a Portal call, a small frame of it
 * goes to the server every 20 s, so people who see the channel get a preview
 * on the user's profile card (like Discord). Stopping deletes it.
 */
export function useStreamThumbnails(target: CallTarget, room: Room) {
  useEffect(() => {
    if (target.kind !== 'portal') return
    const channelId = target.channelId
    let timer: ReturnType<typeof setTimeout> | null = null
    let sharing = false
    let closed = false

    const screen = () => {
      const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)
      const track = pub?.track?.mediaStreamTrack
      return pub && !pub.isMuted && track?.readyState === 'live' ? track : null
    }
    const clear = () => {
      if (timer) clearTimeout(timer)
      timer = null
    }
    const send = async () => {
      timer = null
      const track = screen()
      if (!track) return
      try {
        const frame = await grabFrame(track)
        if (sharing && !closed) await portalApi.uploadStreamPreview(channelId, frame)
      } catch (error) {
        console.warn('[stream-preview] frame failed', error)
      }
      if (sharing && !closed && !timer)
        timer = setTimeout(() => void send(), STREAM_PREVIEW_EVERY_MS)
    }
    const sync = () => {
      const now = !!screen()
      if (now === sharing) return
      sharing = now
      clear()
      if (sharing) timer = setTimeout(() => void send(), FIRST_FRAME_MS)
      else void portalApi.removeStreamPreview(channelId).catch(() => undefined)
    }

    sync()
    room.on(RoomEvent.LocalTrackPublished, sync)
    room.on(RoomEvent.LocalTrackUnpublished, sync)
    room.on(RoomEvent.TrackMuted, sync)
    room.on(RoomEvent.TrackUnmuted, sync)
    return () => {
      closed = true
      clear()
      room.off(RoomEvent.LocalTrackPublished, sync)
      room.off(RoomEvent.LocalTrackUnpublished, sync)
      room.off(RoomEvent.TrackMuted, sync)
      room.off(RoomEvent.TrackUnmuted, sync)
      if (sharing) void portalApi.removeStreamPreview(channelId).catch(() => undefined)
    }
  }, [target.kind, target.channelId, room])
}

/** One frame of a video track as a small WebP. */
async function grabFrame(track: MediaStreamTrack): Promise<Blob> {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.srcObject = new MediaStream([track])
  try {
    await video.play()
    if (!video.videoWidth) {
      await Promise.race([
        new Promise((resolve) => video.addEventListener('resize', resolve, { once: true })),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ])
      if (!video.videoWidth) throw new Error('no frame')
    }
    const { blob } = await toWebp(video, STREAM_PREVIEW_WIDTH, 0.6)
    return blob
  } finally {
    video.pause()
    video.srcObject = null
  }
}
