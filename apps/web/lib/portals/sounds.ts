import type { PortalSound } from '@share/shared/soundboard'
import type { PortalSoundRow } from '@/db/schema'
import type { PortalContext } from './access'
import { canManageMedia } from './permissions'

export function toSound(row: PortalSoundRow): PortalSound {
  return {
    id: row.id,
    portalId: row.portalId,
    name: row.name,
    emoji: row.emoji,
    // `real` keeps 0.7 as 0.69999…
    volume: Math.round(row.volume * 100) / 100,
    durationMs: row.durationMs,
    contentType: row.contentType,
    bytes: row.bytes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  }
}

/** Who added the sound, or Gerenciar sons e recursos, changes or removes it. */
export const canManageSound = (ctx: PortalContext, row: PortalSoundRow) =>
  row.createdBy === ctx.user.id || canManageMedia(ctx.membership)
