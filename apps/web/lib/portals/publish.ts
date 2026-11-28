import type { ChatEnvelope } from '@share/shared/chat'
import { publishPortal, publishUser } from '@/lib/realtime'
import type { ChannelContext } from './access'

/** New stored events of a channel: to its Portal, or to both people of a Sussurro. */
export async function publishMessages(
  ctx: ChannelContext,
  envelopes: (ChatEnvelope & { seq: number })[],
): Promise<void> {
  const channelId = ctx.channel.id
  if (ctx.kind === 'portal') {
    await publishPortal(ctx.portal.id, { type: 'messages', channelId, envelopes })
    return
  }
  await Promise.all(
    [ctx.user.id, ctx.other].map((id) =>
      publishUser(id, { type: 'dm-messages', channelId, envelopes }),
    ),
  )
}

/** Someone joined or left a voice room: Portals list who is in each voice channel. */
export async function publishVoice(ctx: ChannelContext): Promise<void> {
  if (ctx.kind === 'portal') {
    await publishPortal(ctx.portal.id, { type: 'voice', channelId: ctx.channel.id })
  }
}
