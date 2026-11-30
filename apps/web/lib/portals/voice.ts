import type { PortalChannel, VoiceParticipant } from '@share/shared/portal'
import { roomParticipants } from '@/lib/livekit'

/** Who is in each voice channel, by channel id; empty channels are left out. */
export async function voiceByChannel(
  channels: Pick<PortalChannel, 'id' | 'roomId'>[],
): Promise<Record<string, VoiceParticipant[]>> {
  const rooms = channels.flatMap((c) => (c.roomId ? [[c.roomId, c.id] as const] : []))
  if (!rooms.length) return {}
  const byRoom = await roomParticipants(rooms.map(([roomId]) => roomId)).catch(() => new Map())
  const out: Record<string, VoiceParticipant[]> = {}
  for (const [roomId, channelId] of rooms) {
    const people = byRoom.get(roomId)
    if (people?.length) out[channelId] = people
  }
  return out
}
