import type { ErrorResponse } from '@share/shared'
import { del, list } from '@vercel/blob'
import { jsonResponse } from '@/lib/http'
import { publicBlobAuth } from '@/lib/public-blob'
import { requireChannel } from './access'
import { canView } from './permissions'

/**
 * Modo Live's server side: the caller in a voice channel they see (Modo Live
 * is only there), and where the wallpapers live in the public Blob store.
 */
export async function requireVoiceChannel(
  request: Request,
  channelId: string,
  cors: Record<string, string>,
) {
  const ctx = await requireChannel(request, channelId, cors, canView)
  if (ctx instanceof Response) return ctx
  if (ctx.kind !== 'portal' || ctx.channel.kind !== 'voice') {
    return jsonResponse<ErrorResponse>(
      { error: 'O Modo Live é só para canais de voz.' },
      { status: 400, cors },
    )
  }
  return ctx
}

/** Everyone's wallpapers in a voice channel: live-backgrounds/<channel>/<user>/… */
export const liveBackgroundPrefix = (channelId: string) => `live-backgrounds/${channelId}/`

/** Whether a URL is one of ours in the public store (so it is safe to delete). */
export const isPublicBlobUrl = (url: string | null | undefined): url is string =>
  !!url && url.includes('.public.blob.vercel-storage.com/')

/** Deletes every wallpaper of a voice channel that is going away. */
export async function deleteLiveBackgrounds(channelId: string) {
  const auth = publicBlobAuth()
  if (!auth) return
  let cursor: string | undefined
  do {
    const page = await list({
      prefix: liveBackgroundPrefix(channelId),
      cursor,
      limit: 1000,
      ...auth,
    })
    if (page.blobs.length)
      await del(
        page.blobs.map((b) => b.url),
        auth,
      )
    cursor = page.hasMore ? page.cursor : undefined
  } while (cursor)
}
