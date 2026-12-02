import type { ErrorResponse } from '@share/shared'
import {
  isVttVideo,
  VTT_IMAGE_MAX_BYTES,
  VTT_IMAGE_TYPES,
  VTT_VIDEO_MAX_BYTES,
  vttAssetCreateSchema,
  type VttAsset,
  type VttAssetsResponse,
} from '@share/shared/vtt'
import { del, head } from '@vercel/blob'
import { and, desc, eq } from 'drizzle-orm'
import { vttAssets } from '@/db/schema'
import { readBody, requirePortal } from '@/lib/portals/access'
import { canUploadAssets, canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'
import { toAsset } from '@/lib/vtt/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS
const ASSETS_PER_PORTAL = 2000

type Params = { params: Promise<{ pid: string }> }

/** The Portal's maps and tokens, newest first (`?kind=map|token` to filter). */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const kind = new URL(request.url).searchParams.get('kind')
  const rows = await ctx.db
    .select()
    .from(vttAssets)
    .where(
      kind === 'map' || kind === 'token'
        ? and(eq(vttAssets.portalId, ctx.portal.id), eq(vttAssets.kind, kind))
        : eq(vttAssets.portalId, ctx.portal.id),
    )
    .orderBy(desc(vttAssets.createdAt))
    .limit(ASSETS_PER_PORTAL)
  return kit.json<VttAssetsResponse>({ assets: rows.map(toAsset) })
}

/**
 * An uploaded file becomes a map or token of the Portal. The store says what
 * it really is (type and size); a token is always an image, a map may be a
 * video. Anything that does not fit is removed again.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canUploadAssets)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, vttAssetCreateSchema, kit.CORS)
  if (body instanceof Response) return body
  if (!body.pathname.startsWith(`vtt/${ctx.portal.id}/${body.id}/`)) {
    return kit.json<ErrorResponse>({ error: 'Arquivo inválido.' }, 400)
  }
  const blob = await head(body.pathname).catch(() => null)
  if (!blob) return kit.json<ErrorResponse>({ error: 'O arquivo não chegou ao servidor.' }, 400)
  const video = isVttVideo(blob.contentType)
  const image = (VTT_IMAGE_TYPES as readonly string[]).includes(blob.contentType)
  const problem =
    !video && !image
      ? 'Use uma imagem (WebP, PNG, JPG, GIF) ou um vídeo (WebM, MP4).'
      : video && body.kind === 'token'
        ? 'Tokens são imagens.'
        : blob.size > (video ? VTT_VIDEO_MAX_BYTES : VTT_IMAGE_MAX_BYTES)
          ? `O arquivo passa de ${(video ? VTT_VIDEO_MAX_BYTES : VTT_IMAGE_MAX_BYTES) / 1024 / 1024} MB.`
          : null
  if (problem) {
    void del(body.pathname).catch(() => undefined)
    return kit.json<ErrorResponse>({ error: problem }, 400)
  }
  const [row] = await ctx.db
    .insert(vttAssets)
    .values({
      id: body.id,
      portalId: ctx.portal.id,
      kind: body.kind,
      name: body.name,
      pathname: body.pathname,
      contentType: blob.contentType,
      width: body.width,
      height: body.height,
      bytes: blob.size,
      createdBy: ctx.user.id,
    })
    .onConflictDoNothing()
    .returning()
  if (!row) return kit.json<ErrorResponse>({ error: 'Este arquivo já foi registrado.' }, 409)
  return kit.json<VttAsset>(toAsset(row), 201)
}
