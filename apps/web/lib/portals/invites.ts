import { randomInt } from 'node:crypto'
import { ROOM_ID_ALPHABET } from '@share/shared'
import { INVITE_CODE_LENGTH, type InviteState } from '@share/shared/portal'

export function createInviteCode(pick: (max: number) => number = randomInt): string {
  let code = ''
  for (let i = 0; i < INVITE_CODE_LENGTH; i++)
    code += ROOM_ID_ALPHABET[pick(ROOM_ID_ALPHABET.length)]
  return code
}

export function inviteExpiry(minutes: number | null, now = Date.now()): Date | null {
  return minutes === null ? null : new Date(now + minutes * 60_000)
}

export interface InviteFacts {
  uses: number
  maxUses: number | null
  expiresAt: Date | null
  revokedAt: Date | null
}

/** Whether an invite can still be used, before looking at who uses it. */
export function inviteUsable(
  invite: InviteFacts,
  now = Date.now(),
): Exclude<InviteState, 'member' | 'pending' | 'banned'> {
  if (invite.revokedAt) return 'revoked'
  if (invite.expiresAt && invite.expiresAt.getTime() <= now) return 'expired'
  if (invite.maxUses !== null && invite.uses >= invite.maxUses) return 'exhausted'
  return 'ok'
}

/** What the person holding the invite sees, given their current place in the Portal. */
export function inviteState(
  invite: InviteFacts,
  membership: { pending: boolean } | null,
  now = Date.now(),
  banned = false,
): InviteState {
  if (banned) return 'banned'
  if (membership) return membership.pending ? 'pending' : 'member'
  return inviteUsable(invite, now)
}
