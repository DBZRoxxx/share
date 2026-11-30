import { beforeAll, describe, expect, it } from 'vitest'
import { claimableRooms } from './claim-rooms'
import { ownerKeyFor } from './room-access'

beforeAll(() => {
  process.env.LIVEKIT_API_SECRET = 'test-secret'
})

describe('claimableRooms', () => {
  it('moves only rooms the legacy identity still owns, with its owner key', () => {
    const legacy = 'install-1234abcd'
    const owners = new Map<string, string | null>([
      ['room-mine', legacy],
      ['room-taken', 'someone-else'],
      ['room-forged', legacy],
      ['room-gone', null],
    ])
    const result = claimableRooms(
      [
        { roomId: 'room-mine', ownerKey: ownerKeyFor('room-mine', legacy) },
        { roomId: 'room-mine', ownerKey: ownerKeyFor('room-mine', legacy) },
        { roomId: 'room-taken', ownerKey: ownerKeyFor('room-taken', legacy) },
        { roomId: 'room-forged', ownerKey: ownerKeyFor('room-forged', 'other-install') },
        { roomId: 'room-gone', ownerKey: ownerKeyFor('room-gone', legacy) },
      ],
      owners,
      legacy,
    )
    expect(result).toEqual(['room-mine'])
  })
})
