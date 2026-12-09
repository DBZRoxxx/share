import type { ErrorResponse } from '@share/shared'
import {
  LIVE_BG_MAX_BYTES,
  LIVE_BG_TYPES,
  type LiveBackgroundResponse,
} from '@share/shared/live-layout'
import { del, put } from '@vercel/blob'
import { and, eq } from 'drizzle-orm'
import { voiceLayouts } from '@/db/schema'
import {
  isPublicBlobUrl,
  liveBackgroundPrefix,
  requireVoiceChannel,
} from '@/lib/portals/live-layout'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST, DELETE', { limit: 10 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

type Ctx = Exclude<Awaited<ReturnType<typeof requireVoiceChannel>>, Response>

/** The caller's current wallpaper in this channel, if any. */
async function currentBackground(ctx: Ctx) {
  const [row] = await ctx.db
    .select({ background: voiceLayouts.background })
    .from(voiceLayouts)
    .where(and(eq(voiceLayouts.userId, ctx.user.id), eq(voiceLayouts.channelId, ctx.channel.id)))
    .limit(1)
  return row?.background ?? null
}

/** Sets the caller's wallpaper (creating their Modo Live row if they never saved one). */
async function saveBackground(ctx: Ctx, background: string | null) {
  const values = { background, updatedAt: new Date() }
  await ctx.db
    .insert(voiceLayouts)
    .values({ userId: ctx.user.id, channelId: ctx.channel.id, ...values })
    .onConflictDoUpdate({ target: [voiceLayouts.userId, voiceLayouts.channelId], set: values })
}

/**
 * Body: the wallpaper for the caller's Modo Live in this channel (WebP/PNG/JPEG,
 * up to 4 MB; the app sends it as WebP). Stored in the public Blob store under
 * live-backgrounds/<channel>/<user>/ with a random suffix; replaces the old one.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireVoiceChannel(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const auth = publicBlobAuth()
  if (!auth) return kit.json<ErrorResponse>({ error: 'Envio de imagens indisponível.' }, 503)

  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(LIVE_BG_TYPES as readonly string[]).includes(type)) {
    return kit.json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > LIVE_BG_MAX_BYTES) {
    return kit.json<ErrorResponse>(
      { error: `A imagem precisa ter até ${LIVE_BG_MAX_BYTES / 1024 / 1024} MB.` },
      413,
    )
  }

  try {
    const old = await currentBackground(ctx)
    const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
    const blob = await put(
      `${liveBackgroundPrefix(ctx.channel.id)}${ctx.user.id}/background.${ext}`,
      Buffer.from(bytes),
      {
        access: 'public',
        ...auth,
        contentType: type,
        addRandomSuffix: true,
        cacheControlMaxAge: 31_536_000,
      },
    )
    await saveBackground(ctx, blob.url)
    if (isPublicBlobUrl(old)) void del(old, auth).catch(() => undefined)
    return kit.json<LiveBackgroundResponse>({ background: blob.url })
  } catch (error) {
    console.error('live background upload failed', error)
    return kit.json<ErrorResponse>(
      { error: 'Não deu para salvar o papel de parede. Tente de novo.' },
      503,
    )
  }
}

/** Takes the wallpaper off the caller's Modo Live in this channel. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireVoiceChannel(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const old = await currentBackground(ctx)
  if (!old) return new Response(null, { status: 204, headers: kit.CORS })
  await saveBackground(ctx, null)
  const auth = publicBlobAuth()
  if (auth && isPublicBlobUrl(old)) void del(old, auth).catch(() => undefined)
  return new Response(null, { status: 204, headers: kit.CORS })
}
