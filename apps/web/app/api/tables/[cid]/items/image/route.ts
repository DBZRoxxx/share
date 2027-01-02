import type { ErrorResponse } from '@share/shared'
import { ITEM_IMAGE_MAX_BYTES, type ItemImageResponse } from '@share/shared/items'
import { canPublish } from '@share/shared/table'
import { put } from '@vercel/blob'
import { AVATAR_TYPES } from '@/lib/auth/avatar'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Body: a picture (WebP/PNG/JPEG, up to 2 MB) for an item: the Mestre's, or
 * one in a player's inventory. Answers where it is, to save with the item.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canPublish(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Espectadores só assistem.')
  const auth = publicBlobAuth()
  if (!auth) return kit.json<ErrorResponse>({ error: 'Envio de imagens indisponível.' }, 503)
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(AVATAR_TYPES as readonly string[]).includes(type)) {
    return kit.json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > ITEM_IMAGE_MAX_BYTES) {
    return kit.json<ErrorResponse>({ error: 'A imagem precisa ter até 2 MB.' }, 413)
  }
  const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
  try {
    const blob = await put(`items/${ctx.channel.id}/item.${ext}`, Buffer.from(bytes), {
      access: 'public',
      ...auth,
      contentType: type,
      addRandomSuffix: true,
      cacheControlMaxAge: 31_536_000,
    })
    return kit.json<ItemImageResponse>({ url: blob.url }, 201)
  } catch (error) {
    console.error('item image upload failed', error)
    return kit.json<ErrorResponse>({ error: 'Não deu para salvar a imagem. Tente de novo.' }, 503)
  }
}
