import type { PortalChannel, PortalSummary, VoiceParticipant } from '@share/shared/portal'

export interface VoicePresence {
  portal: PortalSummary
  channel: PortalChannel
  participant: VoiceParticipant
}

/**
 * Where someone is in voice, among the channels the user sees (the server
 * only lists those): a channel where they share their screen wins, in case
 * a stale entry still has them somewhere else.
 */
export function findVoicePresence(
  voice: Record<string, VoiceParticipant[]>,
  portals: PortalSummary[],
  userId: string,
): VoicePresence | null {
  let found: VoicePresence | null = null
  for (const portal of portals) {
    for (const channel of portal.channels) {
      const participant = voice[channel.id]?.find((p) => p.identity === userId)
      if (!participant) continue
      if (participant.screen) return { portal, channel, participant }
      found ??= { portal, channel, participant }
    }
  }
  return found
}
