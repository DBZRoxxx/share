import {
  PORTAL_TEMPLATES,
  type ChannelKind,
  type PortalChannel,
  type PortalTemplate,
} from '@share/shared/portal'
import type { ChannelRow } from '@/db/schema'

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
 * New positions for a reorder request. `ids` must list every channel of the
 * Portal exactly once; returns null otherwise.
 */
export function reorder(
  current: Pick<ChannelRow, 'id'>[],
  ids: string[],
): Map<string, number> | null {
  if (ids.length !== current.length || new Set(ids).size !== ids.length) return null
  const known = new Set(current.map((c) => c.id))
  if (!ids.every((id) => known.has(id))) return null
  return new Map(ids.map((id, position) => [id, position]))
}

export function toChannel(row: ChannelRow): PortalChannel {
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
  }
}

export const byPosition = (
  a: { position: number; name: string },
  b: { position: number; name: string },
) => a.position - b.position || a.name.localeCompare(b.name)
