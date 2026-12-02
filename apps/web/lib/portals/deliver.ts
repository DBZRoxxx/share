import type { ChatEnvelope } from '@share/shared/chat'
import { has, isOpenChannel, P } from '@share/shared/permissions'
import type { ChannelContext } from './access'
import { activeMemberships, viewersOf } from './classes'
import { mentionTexts } from './mention-targets'
import { recordMentions } from './mentions'
import { publishMessages } from './publish'

/**
 * Records who new messages mention and publishes them to whoever can see the
 * channel. Mentions are stored first, so a refresh triggered by the message
 * already counts them.
 */
export async function deliverMessages(
  ctx: ChannelContext,
  stored: (ChatEnvelope & { seq: number })[],
): Promise<void> {
  if (!stored.length) return
  if (ctx.kind !== 'portal') return publishMessages(ctx, stored)

  const open = isOpenChannel(ctx.authz.everyone, ctx.authz.defaultClassId, ctx.overrides)
  const needViewers = !open || mentionTexts(stored).length > 0
  const viewerIds = needViewers
    ? viewersOf(
        ctx.authz,
        await activeMemberships(ctx.db, ctx.portal.id, ctx.portal.ownerId, ctx.authz),
        ctx.overrides,
      ).map((m) => m.userId)
    : []
  const mentioned = await recordMentions(
    ctx.db,
    ctx.channel.id,
    ctx.user.id,
    stored,
    viewerIds,
    has(ctx.perms, P.MENTION_HERE),
  ).catch((error: unknown) => {
    console.warn('mentions failed', error)
    return {}
  })
  await publishMessages(ctx, stored, { open, viewerIds, mentioned })
}
