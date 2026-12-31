import { chatEventSchema, isChatAction, type ChatEvent, type ChatSpeaker } from '@share/shared/chat'
import type { RoomCaller } from './room-auth'

/** Client clocks further off than this get the server time. */
export const MAX_CLOCK_SKEW_MS = 30_000

/**
 * Per-room metadata hash fields:
 *   m:<msgId>   author identity
 *   mf:<msgId>  attachment id of that message
 *   f:<fileId>  message that owns the attachment
 *   p:<fileId>  blob pathname once uploaded
 *   r:<msgId>   set for dice rolls (written by the server only)
 *   pr:<msgId>  a private roll's result and who sees it (lib/tables/private-rolls.ts)
 */
export const metaKey = {
  author: (msgId: string) => `m:${msgId}`,
  fileOf: (msgId: string) => `mf:${msgId}`,
  owner: (fileId: string) => `f:${fileId}`,
  path: (fileId: string) => `p:${fileId}`,
  roll: (msgId: string) => `r:${msgId}`,
  privateRoll: (msgId: string) => `pr:${msgId}`,
}

export interface PlannedEvent {
  id: string
  /** Stored log member: the envelope without its seq. */
  member: string
  meta: [string, string][]
  /** Attachment whose blob must be deleted after this event is stored. */
  deleteFileId?: string
}

export interface Plan {
  planned: PlannedEvent[]
  rejected: { id: string; reason: string }[]
}

/**
 * Validates a batch of events from one caller against the room's metadata
 * and prepares them for storage. Authorship rules mirror `applyChatEvent`, so
 * the log never holds an edit or delete a client would refuse.
 */
export async function planEvents({
  caller,
  speaker,
  raw,
  getMeta,
  findUpload,
  refuse,
  now = Date.now(),
}: {
  caller: RoomCaller
  /** The character the caller speaks as (at a mesa), written on their messages. */
  speaker?: ChatSpeaker | null
  raw: unknown[]
  getMeta: (fields: string[]) => Promise<Map<string, string>>
  /** Pathname of the uploaded blob for an attachment, or null if missing. */
  findUpload: (fileId: string) => Promise<string | null>
  /** Why the caller may not send this event (e.g. channel permissions), or null. */
  refuse?: (event: ChatEvent) => string | null
  now?: number
}): Promise<Plan> {
  const rejected: Plan['rejected'] = []
  const events: ChatEvent[] = []
  for (const item of raw) {
    const parsed = chatEventSchema.safeParse(item)
    if (!parsed.success) rejected.push({ id: idOf(item), reason: 'invalid' })
    // Dice rolls are rolled and written by the server (POST /api/tables/<id>/roll).
    else if (parsed.data.kind === 'roll')
      rejected.push({ id: parsed.data.id, reason: 'server only' })
    else {
      const reason = refuse?.(parsed.data)
      if (reason) rejected.push({ id: parsed.data.id, reason })
      else events.push(parsed.data)
    }
  }

  const fields = new Set<string>()
  for (const e of events) {
    if (isChatAction(e)) {
      fields.add(metaKey.author(e.target))
      fields.add(metaKey.fileOf(e.target))
      fields.add(metaKey.roll(e.target))
    } else {
      fields.add(metaKey.author(e.id))
      if (e.kind === 'file') fields.add(metaKey.owner(e.file.id))
    }
  }
  const meta = await getMeta([...fields])

  const planned: PlannedEvent[] = []
  for (const event of events) {
    if (Math.abs(event.ts - now) > MAX_CLOCK_SKEW_MS) event.ts = now
    const writes: [string, string][] = []
    let deleteFileId: string | undefined
    const reject = (reason: string) => rejected.push({ id: event.id, reason })

    if (!isChatAction(event)) {
      const author = meta.get(metaKey.author(event.id))
      if (author && author !== caller.identity) {
        reject('id in use')
        continue
      }
      writes.push([metaKey.author(event.id), caller.identity])
      if (event.kind === 'file') {
        const owner = meta.get(metaKey.owner(event.file.id))
        if (owner && owner !== event.id) {
          reject('file in use')
          continue
        }
        writes.push(
          [metaKey.fileOf(event.id), event.file.id],
          [metaKey.owner(event.file.id), event.id],
        )
      }
    } else {
      const author = meta.get(metaKey.author(event.target))
      // Reactions to a message that has not reached the server yet are fine
      // (clients ignore orphans); changing a message needs to know its author.
      if (event.kind !== 'react' && meta.get(metaKey.roll(event.target))) {
        reject('rolls stay')
        continue
      }
      if (event.kind !== 'react') {
        if (!author) {
          reject('unknown message')
          continue
        }
        if (author !== caller.identity) {
          reject('not the author')
          continue
        }
      }
      const fileId = meta.get(metaKey.fileOf(event.target))
      if (event.kind === 'file-ready') {
        if (!fileId) {
          reject('not a file')
          continue
        }
        const path = await findUpload(fileId)
        if (!path) {
          reject('upload not found')
          continue
        }
        writes.push([metaKey.path(fileId), path])
      }
      if (event.kind === 'delete' && fileId) deleteFileId = fileId
    }

    for (const [k, v] of writes) meta.set(k, v)
    planned.push({
      id: event.id,
      member: JSON.stringify({
        from: caller.identity,
        fromName: caller.name,
        ...(speaker && !isChatAction(event) && { as: speaker }),
        event,
      }),
      meta: writes,
      deleteFileId,
    })
  }
  return { planned, rejected }
}

function idOf(item: unknown): string {
  const id = (item as { id?: unknown } | null)?.id
  return typeof id === 'string' ? id.slice(0, 64) : '?'
}

/** Blob pathname prefix for an attachment; uploads must stay inside it. */
export const uploadPrefix = (roomId: string, fileId: string) => `rooms/${roomId}/${fileId}/`
