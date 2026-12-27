import type { VoiceParticipant } from '@share/shared/portal'
import { ATTR_DEAFENED, parseParticipantMeta } from '@share/shared'
import { RoomServiceClient, TrackSource, type ParticipantInfo } from 'livekit-server-sdk'

let service: RoomServiceClient | null = null

/** LiveKit's server API, or null when the server is not configured. */
export function roomService(): RoomServiceClient | null {
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) return null
  service ??= new RoomServiceClient(
    LIVEKIT_URL.replace(/^ws/, 'http'),
    LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET,
  )
  return service
}

/** Whether someone has an unmuted track of this kind. */
const publishing = (p: ParticipantInfo, source: TrackSource) =>
  p.tracks.some((t) => t.source === source && !t.muted)

/** Who is in each of these rooms right now; rooms nobody is in are left out. */
export async function roomParticipants(
  roomIds: string[],
): Promise<Map<string, VoiceParticipant[]>> {
  const svc = roomService()
  const result = new Map<string, VoiceParticipant[]>()
  if (!svc || !roomIds.length) return result
  // One cheap call to find the rooms with people, then their participants.
  const live = await svc.listRooms(roomIds).catch((error: unknown) => {
    console.error('listRooms failed', error)
    return []
  })
  await Promise.all(
    live
      .filter((r) => r.numParticipants > 0)
      .map(async (room) => {
        const people = await svc.listParticipants(room.name).catch(() => [])
        result.set(
          room.name,
          people.map((p) => ({
            identity: p.identity,
            name: p.name || p.identity.slice(0, 8),
            avatarUrl: parseParticipantMeta(p.metadata)?.avatarUrl ?? null,
            muted: !publishing(p, TrackSource.MICROPHONE),
            deafened: p.attributes?.[ATTR_DEAFENED] === '1',
            camera: publishing(p, TrackSource.CAMERA),
            screen: publishing(p, TrackSource.SCREEN_SHARE),
          })),
        )
      }),
  )
  return result
}

/** Whether someone is in this room right now. */
export async function inRoom(roomId: string, identity: string): Promise<boolean> {
  const svc = roomService()
  if (!svc) return false
  return svc.getParticipant(roomId, identity).then(
    () => true,
    () => false,
  )
}

/** Takes someone out of a room; false when they were not in it. */
export async function removeFromRoom(roomId: string, identity: string): Promise<boolean> {
  if (!(await inRoom(roomId, identity))) return false
  await roomService()!.removeParticipant(roomId, identity)
  return true
}

/** Which of these rooms have someone in them. */
export async function liveRooms(roomIds: string[]): Promise<string[]> {
  const svc = roomService()
  if (!svc || !roomIds.length) return []
  return (await svc.listRooms(roomIds)).filter((r) => r.numParticipants > 0).map((r) => r.name)
}

/**
 * A mesa tag changed for someone who may be in the call right now: update
 * their tag attribute and whether they may publish (spectators only watch).
 * Not in the room: nothing to do (their next token carries the new tag).
 */
export async function reseatParticipant(
  roomId: string,
  identity: string,
  attrs: { tag: string; canPublish: boolean },
): Promise<void> {
  const svc = roomService()
  if (!svc) return
  try {
    await svc.updateParticipant(roomId, identity, {
      attributes: { 'share.tag': attrs.tag },
      permission: {
        canPublish: attrs.canPublish,
        canSubscribe: true,
        canPublishData: true,
        canUpdateMetadata: true,
      },
    })
  } catch {
    // Not connected to that room right now.
  }
}
