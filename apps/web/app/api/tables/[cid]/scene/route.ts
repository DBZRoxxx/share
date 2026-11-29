import type { ErrorResponse } from '@share/shared'
import { canRunTable, type TableDetail } from '@share/shared/table'
import { del, put } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { tables } from '@/db/schema'
import { AVATAR_TYPES } from '@/lib/auth/avatar'
import { publicBlobAuth } from '@/lib/public-blob'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS
const SCENE_MAX_BYTES = 4 * 1024 * 1024

type Params = { params: Promise<{ cid: string }> }

/** Body: the scene image (WebP/PNG/JPEG, up to 4 MB). Mestres and mesa admins. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre muda a cena.')
  const auth = publicBlobAuth()
  if (!auth) return kit.json<ErrorResponse>({ error: 'Envio de imagens indisponível.' }, 503)

  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(AVATAR_TYPES as readonly string[]).includes(type)) {
    return kit.json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > SCENE_MAX_BYTES) {
    return kit.json<ErrorResponse>({ error: 'A imagem precisa ter até 4 MB.' }, 413)
  }
  try {
    const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
    // Random suffix: the URL is only known to the mesa.
    const blob = await put(`tables/${ctx.channel.id}/scene.${ext}`, Buffer.from(bytes), {
      access: 'public',
      ...auth,
      contentType: type,
      addRandomSuffix: true,
      cacheControlMaxAge: 31_536_000,
    })
    await ctx.db
      .update(tables)
      .set({ sceneUrl: blob.url })
      .where(eq(tables.channelId, ctx.channel.id))
    const old = ctx.table.sceneUrl
    if (old?.includes('.public.blob.vercel-storage.com/'))
      void del(old, auth).catch(() => undefined)
    void publishPortal(ctx.portal.id, { type: 'table', channelId: ctx.channel.id })
    return kit.json<TableDetail>(
      await tableDetail(ctx.db, ctx.channel, { ...ctx.table, sceneUrl: blob.url }, ctx.user.id),
    )
  } catch (error) {
    console.error('scene upload failed', error)
    return kit.json<ErrorResponse>({ error: 'Não deu para salvar a cena. Tente de novo.' }, 503)
  }
}
