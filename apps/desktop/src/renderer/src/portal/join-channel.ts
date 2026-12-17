import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { toast } from 'sonner'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'

/**
 * Like Discord: clicking a voice channel or a mesa opens it and joins the call
 * right away (switching from any other call). Text channels just open.
 */
export function openChannelRow(portal: PortalSummary, channel: PortalChannel) {
  useNav.getState().openPortal(portal.id, channel.id)
  if (channel.kind === 'text' || !channel.roomId) return
  if (!has(channel.permissions, P.CONNECT)) {
    toast('Você não tem permissão para entrar neste canal.', { id: `no-connect-${channel.id}` })
    return
  }
  useCall.getState().join({
    kind: 'portal',
    portalId: portal.id,
    channelId: channel.id,
    roomId: channel.roomId,
    name: channel.name,
    place: portal.name,
    ...(channel.kind === 'table' && { channelKind: 'table' as const }),
  })
}
