import { isGone, type VttItem, type VttItemUpdate, type VttOp } from './schema'

/**
 * Local first: what the app shows is the server's state with the user's own
 * pending operations applied on top. A pending operation leaves the queue
 * when the server answers it: applied (its result becomes server state) or
 * refused (it simply stops being applied, so only it is undone).
 */

export type Items = ReadonlyMap<string, VttItem>

export interface Pending {
  op: VttOp
  /** Who made it (the item's owner when it creates one). */
  userId: string
}

/** One operation on a set of items (a new map; the input is not changed). */
export function applyOp(items: Items, { op, userId }: Pending): Map<string, VttItem> {
  const next = new Map(items)
  if (op.type === 'delete') {
    next.delete(op.id)
    return next
  }
  const current = items.get(op.item.id)
  next.set(op.item.id, {
    ...op.item,
    ownerId: current?.ownerId ?? userId,
    seq: current?.seq ?? 0,
  } as VttItem)
  return next
}

/** What to show: the server's items with the pending operations on top, in order. */
export function view(server: Items, pending: readonly Pending[]): Map<string, VttItem> {
  let items = new Map(server)
  for (const p of pending) items = applyOp(items, p)
  return items
}

/**
 * Server updates merged into the server state. An update older than what is
 * already known for that item is ignored (updates may arrive out of order,
 * through the realtime hint and through an operation's answer).
 */
export function mergeServer(
  server: Items,
  updates: readonly VttItemUpdate[],
): Map<string, VttItem> {
  const next = new Map(server)
  for (const u of updates) {
    const known = next.get(u.id)
    if (known && known.seq > u.seq) continue
    if (isGone(u)) next.delete(u.id)
    else next.set(u.id, u)
  }
  return next
}

/** The queue without the operations the server has answered. */
export function settle(pending: readonly Pending[], answered: ReadonlySet<string>): Pending[] {
  return pending.filter((p) => !answered.has(p.op.opId))
}

/**
 * Pending operations on the same item collapse into the last one: a token
 * dragged five times needs only its final place sent, and an upsert always
 * carries the whole item, so the last one also stands for an earlier create.
 */
export function compact(pending: readonly Pending[]): Pending[] {
  const last = new Map<string, number>()
  pending.forEach((p, i) => last.set(targetOf(p.op), i))
  return pending.filter((p, i) => last.get(targetOf(p.op)) === i)
}

const targetOf = (op: VttOp) => (op.type === 'delete' ? op.id : op.item.id)
