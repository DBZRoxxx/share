import type { ErrorResponse } from '@share/shared'
import type { CharacterData, CharacterResponse, SheetLayout } from '@share/shared/sheet'
import { del, put } from '@vercel/blob'
import { AVATAR_TYPES } from '@/lib/auth/avatar'
import { forbidden } from '@/lib/portals/access'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'
import { requireCharacter } from '@/lib/sheets/access'
import { notifyCharacter, notifyCharacterName } from '@/lib/sheets/notify'
import { saveCharacter } from '@/lib/sheets/save'
import { publishedTemplate, toCharacter } from '@/lib/sheets/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS
const IMAGE_MAX_BYTES = 2 * 1024 * 1024

type Params = { params: Promise<{ id: string }> }

/**
 * Body: an image (WebP/PNG/JPEG, up to 2 MB) for the image field `?field=`.
 * The sheet's first image field is also the character's portrait.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  const template = publishedTemplate(
    ctx.template,
    ctx.link ?? { publishedLayout: null, publishedVersion: null },
  )
  const layout = template.layout as SheetLayout
  const key = new URL(request.url).searchParams.get('field') ?? ''
  const field = layout.fields.find((f) => f.key === key && f.type === 'image')
  if (!field) return kit.json<ErrorResponse>({ error: 'Campo de imagem não encontrado.' }, 400)
  if (field.editableBy === 'mestre' ? !ctx.isMestre : !ctx.isOwner && !ctx.isMestre) {
    return forbidden(kit.CORS, 'Você não muda esta imagem.')
  }
  const auth = publicBlobAuth()
  if (!auth) return kit.json<ErrorResponse>({ error: 'Envio de imagens indisponível.' }, 503)
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? ''
  if (!(AVATAR_TYPES as readonly string[]).includes(type)) {
    return kit.json<ErrorResponse>({ error: 'Use uma imagem PNG, JPG ou WebP.' }, 415)
  }
  const bytes = await request.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > IMAGE_MAX_BYTES) {
    return kit.json<ErrorResponse>({ error: 'A imagem precisa ter até 2 MB.' }, 413)
  }
  try {
    const ext = type === 'image/png' ? 'png' : type === 'image/jpeg' ? 'jpg' : 'webp'
    // Random suffix: only the owner and the Mestre know the URL, and of the
    // portrait of a character in play, the mesa.
    const blob = await put(`characters/${ctx.character.id}/${key}.${ext}`, Buffer.from(bytes), {
      access: 'public',
      ...auth,
      contentType: type,
      addRandomSuffix: true,
      cacheControlMaxAge: 31_536_000,
    })
    const isPortrait = layout.fields.find((f) => f.type === 'image')?.key === key
    let old: unknown
    // The sheet may have been filled in while the picture was sent.
    const saved = await saveCharacter(ctx.db, ctx.character, (row) => {
      const data = row.data as CharacterData
      old = data[key]
      return {
        data: { ...data, [key]: blob.url },
        ...(isPortrait ? { portraitUrl: blob.url } : {}),
      }
    })
    if (!saved || 'error' in saved) {
      void del(blob.url, auth).catch(() => undefined)
      return saved
        ? kit.json<ErrorResponse>({ error: saved.error }, saved.status)
        : kit.json<ErrorResponse>({ error: 'Personagem não encontrado.' }, 404)
    }
    const { row } = saved
    if (typeof old === 'string' && old.includes('.public.blob.vercel-storage.com/')) {
      void del(old, auth).catch(() => undefined)
    }
    void notifyCharacter(ctx.db, row)
    if (isPortrait) void notifyCharacterName(ctx.db, ctx.channel.id)
    return kit.json<CharacterResponse>({
      character: toCharacter(row, ctx.ownerName),
      template,
      isMestre: ctx.isMestre,
    })
  } catch (error) {
    console.error('character image upload failed', error)
    return kit.json<ErrorResponse>({ error: 'Não deu para salvar a imagem. Tente de novo.' }, 503)
  }
}
