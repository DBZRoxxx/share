import { checkOwnerKey } from './room-access'

export interface ClaimEntry {
  roomId: string
  ownerKey: string
}

/**
 * Rooms a pre-account owner may move to their account: the room must still be
 * owned by `legacyIdentity` and the caller must hold that identity's owner key,
 * which only the original install received.
 */
export function claimableRooms(
  entries: ClaimEntry[],
  owners: Map<string, string | null>,
  legacyIdentity: string,
): string[] {
  const seen = new Set<string>()
  return entries
    .filter(({ roomId, ownerKey }) => {
      if (seen.has(roomId)) return false
      seen.add(roomId)
      return (
        owners.get(roomId) === legacyIdentity && checkOwnerKey(roomId, legacyIdentity, ownerKey)
      )
    })
    .map((e) => e.roomId)
}
