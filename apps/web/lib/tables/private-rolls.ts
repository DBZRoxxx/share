import type { RollResult } from '@share/shared/chat'
import type { RollMode, TableSeat } from '@share/shared/table'
import type { Db } from '@/db'
import { metaKey } from '@/lib/chat-plan'
import { getChannelMeta, type StoredEnvelope } from '@/lib/portals/channel-db'

/**
 * Private rolls: the mesa's chat, which everyone reads, only says one was
 * rolled. Its result is kept apart, with who sees it.
 */

interface PrivateRoll {
  to: string[]
  result: RollResult
}

/**
 * How a roll is made, from what was asked. The Mestre rolling for the Mestre
 * rolls for themselves. Null: they may not (only the Mestre could, in apps up
 * to 0.47).
 */
export function rollMode(
  asked: { mode?: RollMode; secret: boolean },
  seat: TableSeat,
): RollMode | null {
  const mestre = seat.tag === 'mestre'
  if (!asked.mode) return asked.secret ? (mestre ? 'self' : null) : 'public'
  return asked.mode === 'gm' && mestre ? 'self' : asked.mode
}

export const privateRollMeta = (msgId: string, roll: PrivateRoll): [string, string] => [
  metaKey.privateRoll(msgId),
  JSON.stringify(roll),
]

/** Whether the event is a private roll without its result. */
const isHidden = ({ event }: StoredEnvelope) => event.kind === 'roll' && !event.result && !!event.to

/** The events as `userId` sees them: with the results of the private rolls meant for them. */
export async function fillPrivateRolls(
  db: Db,
  channelId: string,
  userId: string,
  events: StoredEnvelope[],
): Promise<StoredEnvelope[]> {
  const hidden = events.filter(isHidden)
  if (!hidden.length) return events
  const meta = await getChannelMeta(
    db,
    channelId,
    hidden.map((e) => metaKey.privateRoll(e.event.id)),
  )
  return events.map((e) => {
    const stored = isHidden(e) ? meta.get(metaKey.privateRoll(e.event.id)) : undefined
    return stored ? withResult(e, JSON.parse(stored) as PrivateRoll, userId) : e
  })
}

export function withResult(
  envelope: StoredEnvelope,
  roll: PrivateRoll,
  userId: string,
): StoredEnvelope {
  if (envelope.event.kind !== 'roll' || !roll.to.includes(userId)) return envelope
  return { ...envelope, event: { ...envelope.event, result: roll.result } }
}
