import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { useMemo } from 'react'
import { toast } from 'sonner'
import { useCall, type CallTarget } from '@/stores/call'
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
  useCall.getState().join(callTarget(portal, channel, channel.roomId))
}

export const callTarget = (
  portal: PortalSummary,
  channel: PortalChannel,
  roomId: string,
): CallTarget => ({
  kind: 'portal',
  portalId: portal.id,
  channelId: channel.id,
  roomId,
  name: channel.name,
  place: portal.name,
  ...(channel.kind === 'table' && { channelKind: 'table' as const }),
})

/** The Portal plus the channel the user was moved to for one call, while they are in it. */
export function useWithGuestChannel(portal: PortalSummary | null): PortalSummary | null {
  const guest = useCall((s) => s.target?.guest)
  return useMemo(() => {
    if (!portal || !guest || guest.portalId !== portal.id) return portal
    if (portal.channels.some((c) => c.id === guest.id)) return portal
    return { ...portal, channels: [...portal.channels, guest] }
  }, [portal, guest])
}
