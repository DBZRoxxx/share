import { canBan as banRule, canKick as kickRule, has, P } from '@share/shared/permissions'

/** Someone's place in a Portal, as the permission rules need it. */
export interface Membership {
  userId: string
  /** Asked to join and waits for approval: sees nothing yet. */
  pending: boolean
  owner: boolean
  /** Classes they hold (@todos is implied, not listed). */
  classIds: string[]
  /** Their bits in the Portal (before channel overrides); everything for the owner. */
  permissions: number
  /** Position of their top Class (-1 for the owner, Infinity without Classes). */
  rank: number
}

const active = (m: Membership | null): m is Membership => !!m && !m.pending
const can =
  (bit: number) =>
  (m: Membership | null): boolean =>
    active(m) && has(m.permissions, bit)

/** Reads the Portal and the channels they can see. */
export const canView = (m: Membership | null) => active(m)

/** Renames the Portal, changes its icon and join mode. */
export const canEditPortal = can(P.MANAGE_PORTAL)
/** Creates, renames, reorders and deletes channels; sets their permissions. */
export const canManageChannels = can(P.MANAGE_CHANNELS)
export const canManageClasses = can(P.MANAGE_CLASSES)
export const canCreateInvite = can(P.CREATE_INVITES)
/** Sees and revokes everyone's invites. */
export const canManageInvites = can(P.MANAGE_INVITES)
/** Accepts or refuses people waiting to join. */
export const canApprove = can(P.APPROVE_MEMBERS)
export const canCreateTables = can(P.CREATE_TABLES)
export const canUploadSounds = can(P.UPLOAD_SOUNDS)
export const canUploadAssets = can(P.UPLOAD_ASSETS)
/** Edits or deletes sounds, assets and sheet templates others made. */
export const canManageMedia = can(P.MANAGE_MEDIA)

/** Moves people between voice channels and disconnects them. */
export const canMoveMembers = can(P.MOVE_MEMBERS)
/** Sees who is banned and lifts bans. */
export const canManageBans = can(P.BAN_MEMBERS)

export const canBanMember = (actor: Membership | null, target: Membership) =>
  active(actor) && banRule(actor, target)

export const canRevokeInvite = (m: Membership | null, createdBy: string | null) =>
  active(m) && (has(m.permissions, P.MANAGE_INVITES) || createdBy === m.userId)

/**
 * Removes someone: refusing a request needs Aprovar entradas; removing a member
 * needs Expulsar membros and a top Class above theirs. Leaving is separate.
 */
export function canRemove(actor: Membership | null, target: Membership): boolean {
  if (!active(actor)) return false
  if (target.pending) return has(actor.permissions, P.APPROVE_MEMBERS)
  return kickRule(actor, target)
}

/** Only the owner deletes the Portal; the owner cannot leave it. */
export const canDeletePortal = (m: Membership | null) => active(m) && m.owner
export const canLeave = (m: Membership | null) => !!m && !m.owner
