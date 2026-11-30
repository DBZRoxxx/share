import type { ErrorResponse } from '@share/shared'
import {
  characterPatchSchema,
  type CharacterData,
  type CharacterResponse,
  type SheetLayout,
} from '@share/shared/sheet'
import { del } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { characters } from '@/db/schema'
import { forbidden, readBody } from '@/lib/portals/access'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'
import { requireCharacter, type CharacterContext } from '@/lib/sheets/access'
import { applyDataPatch } from '@/lib/sheets/data'
import { notifyCharacter, notifyCharacterName } from '@/lib/sheets/notify'
import { publishedTemplate, toCharacter } from '@/lib/sheets/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PATCH, DELETE', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

const response = (ctx: CharacterContext, row = ctx.character): CharacterResponse => ({
  character: toCharacter(row, ctx.ownerName),
  template: publishedTemplate(
    ctx.template,
    ctx.link ?? { publishedLayout: null, publishedVersion: null },
  ),
  isMestre: ctx.isMestre,
})

/** The character and the sheet it is drawn on. Owner and Mestre only. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  return kit.json<CharacterResponse>(response(ctx))
}

/**
 * Renames the character and/or changes some fields. The owner fills their
 * fields; the Mestre may change any field, including Mestre-only ones.
 */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, characterPatchSchema, kit.CORS)
  if (body instanceof Response) return body
  const layout = response(ctx).template.layout as SheetLayout
  const set: Partial<typeof characters.$inferInsert> = { updatedAt: new Date() }
  if (body.name !== undefined) {
    if (!ctx.isOwner) return forbidden(kit.CORS, 'Só o dono renomeia o personagem.')
    set.name = body.name
  }
  if (body.data) {
    const result = applyDataPatch(
      layout,
      ctx.character.data as CharacterData,
      body.data,
      ctx.isMestre,
    )
    if ('error' in result) return kit.json<ErrorResponse>({ error: result.error }, result.status)
    set.data = result.data
    const portraitKey = layout.fields.find((f) => f.type === 'image')?.key
    if (portraitKey && body.data[portraitKey] === '') set.portraitUrl = null
  }
  const [row] = await ctx.db
    .update(characters)
    .set(set)
    .where(eq(characters.id, ctx.character.id))
    .returning()
  void notifyCharacter(ctx.db, row!)
  if (body.name !== undefined) void notifyCharacterName(ctx.db, ctx.channel.id)
  return kit.json<CharacterResponse>(response(ctx, row!))
}

/** Deletes the character (its owner only). */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.isOwner) return forbidden(kit.CORS, 'Só o dono apaga o personagem.')
  await ctx.db.delete(characters).where(eq(characters.id, ctx.character.id))
  const auth = publicBlobAuth()
  const urls = Object.values(ctx.character.data as CharacterData).filter(
    (v): v is string =>
      typeof v === 'string' && v.includes('.public.blob.vercel-storage.com/characters/'),
  )
  if (auth) for (const url of urls) void del(url, auth).catch(() => undefined)
  void notifyCharacter(ctx.db, ctx.character, true)
  void notifyCharacterName(ctx.db, ctx.channel.id)
  return new Response(null, { status: 204, headers: kit.CORS })
}
