import type { ChatEnvelope } from '@share/shared/chat'
import { publishPortal, publishUser } from '@/lib/realtime'
import type { ChannelContext } from './access'

/**
 * New stored events of a channel: to the whole Portal when everyone sees the
 * channel, otherwise to each person who does (`viewerIds`, needed then); to
 * both people of a Sussurro.
 */
export async function publishMessages(
  ctx: ChannelContext,
  envelopes: (ChatEnvelope & { seq: number })[],
  opts: { open?: boolean; viewerIds?: string[]; mentioned?: Record<number, string[]> } = {},
): Promise<void> {
  const channelId = ctx.channel.id
  if (ctx.kind === 'portal') {
    const mentioned =
      opts.mentioned && Object.keys(opts.mentioned).length ? opts.mentioned : undefined
    if (opts.open) {
      await publishPortal(ctx.portal.id, { type: 'messages', channelId, envelopes, mentioned })
      return
    }
    await Promise.all(
      (opts.viewerIds ?? []).map((id) =>
        publishUser(id, {
          type: 'channel-messages',
          portalId: ctx.portal.id,
          channelId,
          envelopes,
          mentioned,
        }),
      ),
    )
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
