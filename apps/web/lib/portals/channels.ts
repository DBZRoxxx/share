import {
  PORTAL_TEMPLATES,
  type ChannelKind,
  type PortalChannel,
  type PortalTemplate,
} from '@share/shared/portal'
import { isPrivateChannel, type ChannelOverrides } from '@share/shared/permissions'
import type { ChannelRow } from '@/db/schema'
import type { PortalAuthz } from './classes'

export interface NewChannel {
  kind: ChannelKind
  name: string
  topic: string
  position: number
  roomId: string | null
}

/** The channels a new Portal starts with. Voice channels get their own LiveKit room. */
export function templateChannels(template: PortalTemplate, newRoomId: () => string): NewChannel[] {
  return PORTAL_TEMPLATES[template].channels.map((c, position) => ({
    kind: c.kind,
    name: c.name,
    topic: c.topic,
    position,
    roomId: c.kind === 'voice' ? newRoomId() : null,
  }))
}

/** Position for a channel added at the end. */
export function nextPosition(existing: Pick<ChannelRow, 'position'>[]): number {
  return existing.reduce((max, c) => Math.max(max, c.position + 1), 0)
}

/**
 * New positions for a reorder request. `ids` must list every channel the
 * caller sees exactly once (returns null otherwise); channels hidden from them
 * keep their place among the others.
 */
export function reorder(
  current: Pick<ChannelRow, 'id' | 'position' | 'name'>[],
  ids: string[],
  visible: (id: string) => boolean = () => true,
): Map<string, number> | null {
  const sorted = [...current].sort(byPosition)
  const seen = sorted.filter((c) => visible(c.id))
  if (ids.length !== seen.length || new Set(ids).size !== ids.length) return null
  const known = new Set(seen.map((c) => c.id))
  if (!ids.every((id) => known.has(id))) return null
  let next = 0
  const order = sorted.map((c) => (visible(c.id) ? ids[next++]! : c.id))
  return new Map(order.map((id, position) => [id, position]))
}

/** `permissions`: the caller's bits in the channel. */
export function toChannel(
  row: ChannelRow,
  permissions: number,
  authz: PortalAuthz,
  overrides: ChannelOverrides,
): PortalChannel {
  return {
    id: row.id,
    // Portal channels always have a Portal and are text or voice (dm: Sussurros).
    portalId: row.portalId!,
    kind: row.kind as PortalChannel['kind'],
    name: row.name,
    topic: row.topic,
    position: row.position,
    roomId: row.roomId,
    lastSeq: row.lastSeq,
    permissions,
    private: isPrivateChannel(authz.everyone, authz.defaultClassId, overrides),
  }
}

export const byPosition = (
  a: { position: number; name: string },
  b: { position: number; name: string },
) => a.position - b.position || a.name.localeCompare(b.name)
