import { isOpenChannel } from '@share/shared/permissions'
import type { TypingSignal } from '@share/shared/portal'
import { publishPortal, publishUser } from '@/lib/realtime'
import type { ChannelContext } from './access'
import { activeMemberships, viewersOf } from './classes'

/**
 * Tells whoever sees the channel that the caller is typing: the whole Portal
 * when everyone sees it, otherwise each person who does; the other person of
 * a Sussurro. Nothing is stored (clients drop signals that come late).
 */
export async function publishTyping(ctx: ChannelContext): Promise<void> {
  const signal: TypingSignal = {
    channelId: ctx.channel.id,
    from: { id: ctx.user.id, nickname: ctx.user.nickname },
    ts: Date.now(),
  }
  if (ctx.kind === 'dm') {
    await publishUser(ctx.other, { type: 'typing', ...signal })
    return
  }
  if (isOpenChannel(ctx.authz.everyone, ctx.authz.defaultClassId, ctx.overrides)) {
    await publishPortal(ctx.portal.id, { type: 'typing', ...signal })
    return
  }
  const members = await activeMemberships(ctx.db, ctx.portal.id, ctx.portal.ownerId, ctx.authz)
  await Promise.all(
    viewersOf(ctx.authz, members, ctx.overrides)
      .filter((m) => m.userId !== ctx.user.id)
      .map((m) => publishUser(m.userId, { type: 'typing', ...signal })),
  )
}
