import type { InvitePolicy, PortalRole } from '@share/shared/portal'

/** Someone's place in a Portal, as the permission rules need it. */
export interface Membership {
  userId: string
  role: PortalRole
  /** Asked to join and waits for an admin: sees nothing yet. */
  pending: boolean
  owner: boolean
}

const active = (m: Membership | null): m is Membership => !!m && !m.pending
const admin = (m: Membership | null): m is Membership => active(m) && m.role === 'admin'

/** Reads the Portal, its channels and messages, joins its voice channels. */
export const canView = (m: Membership | null) => active(m)

/** Renames the Portal, changes its icon, join mode and invite policy. */
export const canEditPortal = (m: Membership | null) => admin(m)

/** Creates, renames, reorders and deletes channels. */
export const canManageChannels = (m: Membership | null) => admin(m)

/** Creates invites; revokes the ones they made (admins revoke any). */
export const canInvite = (m: Membership | null, policy: InvitePolicy) =>
  admin(m) || (active(m) && policy === 'members')

export const canRevokeInvite = (m: Membership | null, createdBy: string | null) =>
  active(m) && (m.role === 'admin' || createdBy === m.userId)

/** Accepts or refuses people waiting to join. */
export const canApprove = (m: Membership | null) => admin(m)

/** Promotes to or demotes from admin. Nobody changes the owner, nor their own role. */
export const canChangeRole = (actor: Membership | null, target: Membership) =>
  admin(actor) && !target.owner && target.userId !== actor.userId && !target.pending

/** Removes someone (or refuses a request). Leaving is a separate action. */
export const canRemove = (actor: Membership | null, target: Membership) =>
  admin(actor) && !target.owner && target.userId !== actor.userId

/** Only the owner deletes the Portal; the owner cannot leave it. */
export const canDeletePortal = (m: Membership | null) => active(m) && m.owner
export const canLeave = (m: Membership | null) => !!m && !m.owner
