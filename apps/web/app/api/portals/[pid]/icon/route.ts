import type { ErrorResponse } from '@share/shared'
import type { PortalResponse } from '@share/shared/portal'
import { del, put } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { portals } from '@/db/schema'
import { AVATAR_MAX_BYTES, AVATAR_TYPES } from '@/lib/auth/avatar'
import { requirePortal } from '@/lib/portals/access'
import { canEditPortal } from '@/lib/portals/permissions'
import { portalSummary, touched } from '@/lib/portals/store'
import { publicBlobAuth } from '@/lib/public-blob'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 10 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Body: the already-cropped icon (WebP/PNG/JPEG, up to 1 MB). Admins only. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canEditPortal)
  if (ctx instanceof Response) return ctx
  const auth = publicBlobAuth()
  if (!auth) return kit.json<ErrorResponse>({ error: 'Envio de imagens indisponível.' }, 503)

  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(AVATAR_TYPES as readonly string[]).includes(type)) {
    return kit.json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > AVATAR_MAX_BYTES) {
    return kit.json<ErrorResponse>({ error: 'A imagem precisa ter até 1 MB.' }, 413)
  }

  try {
    const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
    const blob = await put(`portals/${ctx.portal.id}/icon.${ext}`, Buffer.from(bytes), {
      access: 'public',
      ...auth,
      contentType: type,
      addRandomSuffix: true,
      cacheControlMaxAge: 31_536_000,
    })
    const [row] = await ctx.db
      .update(portals)
      .set({ iconUrl: blob.url, ...touched() })
      .where(eq(portals.id, ctx.portal.id))
      .returning()
    const old = ctx.portal.iconUrl
    if (old?.includes('.public.blob.vercel-storage.com/'))
      void del(old, auth).catch(() => undefined)
    void publishPortal(ctx.portal.id, { type: 'portal' })
    return kit.json<PortalResponse>({
      portal: await portalSummary(ctx.db, row ?? ctx.portal, ctx.membership!),
    })
  } catch (error) {
    console.error('portal icon upload failed', error)
    return kit.json<ErrorResponse>({ error: 'Não deu para salvar o ícone. Tente de novo.' }, 503)
  }
}
