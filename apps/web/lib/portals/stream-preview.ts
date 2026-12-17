import {
  STREAM_PREVIEW_MAX_BYTES,
  STREAM_PREVIEW_TTL_S,
  STREAM_PREVIEW_TYPES,
  type StreamPreviewResponse,
} from '@share/shared/portal'
import type { Redis } from '@upstash/redis'

/**
 * The last frame of someone's screen share in a channel, for the preview on
 * their profile card. Kept in Redis for a short while only: the app sends a
 * new one every few seconds while sharing and deletes it when it stops.
 */
const key = (channelId: string, userId: string) => `stream-preview:{${channelId}}:${userId}`

/** Why an upload is refused (status and message), or null when it is fine. */
export function previewProblem(
  type: string,
  size: number,
): { status: number; error: string } | null {
  if (!(STREAM_PREVIEW_TYPES as readonly string[]).includes(type)) {
    return { status: 415, error: 'Use uma imagem WebP ou JPEG.' }
  }
  if (size <= 0 || size > STREAM_PREVIEW_MAX_BYTES) {
    return { status: 413, error: `A prévia precisa ter até ${STREAM_PREVIEW_MAX_BYTES / 1024} KB.` }
  }
  return null
}

/** The content type of a request, without parameters. */
export const contentType = (request: Request) =>
  (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''

export async function savePreview(
  redis: Redis,
  channelId: string,
  userId: string,
  type: string,
  bytes: ArrayBuffer,
): Promise<void> {
  const value: StreamPreviewResponse = {
    image: `data:${type};base64,${Buffer.from(bytes).toString('base64')}`,
    at: Date.now(),
  }
  await redis.set(key(channelId, userId), JSON.stringify(value), { ex: STREAM_PREVIEW_TTL_S })
}

export async function loadPreview(
  redis: Redis,
  channelId: string,
  userId: string,
): Promise<StreamPreviewResponse | null> {
  const raw = await redis.get<string>(key(channelId, userId))
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as StreamPreviewResponse
  } catch {
    return null
  }
}

export async function dropPreview(redis: Redis, channelId: string, userId: string): Promise<void> {
  await redis.del(key(channelId, userId))
}
