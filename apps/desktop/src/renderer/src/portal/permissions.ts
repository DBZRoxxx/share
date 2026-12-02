import {
  canKick,
  canManageClass,
  has,
  hoistGroup,
  nameColor,
  P,
  type PortalClass,
} from '@share/shared/permissions'
import type { PortalMember, PortalSummary } from '@share/shared/portal'
import { useMemo } from 'react'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'

/**
 * What the user may do in a Portal, from the bits the server computed for them
 * (the server checks again; this only hides what would be refused).
 */
export interface PortalPerms {
  owner: boolean
  permissions: number
  rank: number
  has: (bit: number) => boolean
  /** The user's bits in one of the channels they see (0 if not there). */
  channel: (channelId: string) => number
  canManageClass: (cls: PortalClass) => boolean
  canKick: (member: PortalMember) => boolean
  /** Any of the sections of the Portal settings. */
  canOpenSettings: boolean
}

export function rankOfMember(
  member: Pick<PortalMember, 'owner' | 'classIds'>,
  classes: readonly PortalClass[],
): number {
  if (member.owner) return -1
  let rank = Infinity
  for (const c of classes) {
    if (!c.isDefault && member.classIds.includes(c.id)) rank = Math.min(rank, c.position)
  }
  return rank
}

export function portalPerms(portal: PortalSummary, userId: string | undefined): PortalPerms {
  const owner = !!userId && portal.ownerId === userId
  const permissions = portal.permissions
  const rank = rankOfMember({ owner, classIds: portal.classIds }, portal.classes)
  const actor = { owner, permissions, rank, userId: userId ?? '' }
  return {
    owner,
    permissions,
    rank,
    has: (bit) => has(permissions, bit),
    channel: (channelId) => portal.channels.find((c) => c.id === channelId)?.permissions ?? 0,
    canManageClass: (cls) => canManageClass(actor, cls),
    canKick: (member) => canKick(actor, { ...member, rank: rankOfMember(member, portal.classes) }),
    canOpenSettings:
      owner ||
      (permissions &
        (P.MANAGE_PORTAL |
          P.MANAGE_CLASSES |
          P.KICK_MEMBERS |
          P.APPROVE_MEMBERS |
          P.MANAGE_INVITES)) !==
        0,
  }
}

export function usePortalPerms(portal: PortalSummary): PortalPerms {
  const me = useAuth((s) => s.profile?.id)
  return portalPerms(portal, me)
}

/** The Classes' color for each member's name (their top Class with a color). */
export function useNameColors(
  portalId: string | null | undefined,
): (userId: string) => string | null {
  const classes = usePortals((s) => s.portals.find((p) => p.id === portalId)?.classes)
  const members = usePortals((s) => (portalId ? s.members[portalId] : undefined))
  return useMemo(() => {
    const colors = new Map(
      classes && members ? members.map((m) => [m.userId, nameColor(m.classIds, classes)]) : [],
    )
    return (userId: string) => colors.get(userId) ?? null
  }, [classes, members])
}

/** Members grouped for the member list: one group per Class shown separately, then the rest. */
export function groupMembers(
  members: readonly PortalMember[],
  classes: readonly PortalClass[],
): { cls: PortalClass | null; members: PortalMember[] }[] {
  const groups = new Map<string | null, PortalMember[]>()
  for (const m of members) {
    const key = hoistGroup(m.classIds, classes)?.id ?? null
    groups.set(key, [...(groups.get(key) ?? []), m])
  }
  const out: { cls: PortalClass | null; members: PortalMember[] }[] = []
  for (const cls of [...classes].sort((a, b) => a.position - b.position)) {
    const list = groups.get(cls.id)
    if (list?.length && !cls.isDefault) out.push({ cls, members: list })
  }
  const rest = groups.get(null)
  if (rest?.length) out.push({ cls: null, members: rest })
  return out
}
