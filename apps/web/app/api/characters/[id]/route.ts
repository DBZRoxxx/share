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
import { readBody } from '@/lib/portals/access'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'
import { characterResponse, requireCharacter } from '@/lib/sheets/access'
import { applyDataPatch, isCharacterImage } from '@/lib/sheets/data'
import { notifyCharacter, notifyCharacterName } from '@/lib/sheets/notify'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PATCH, DELETE', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/** The character and the sheet it is drawn on. Owner and Mestre only. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  return kit.json<CharacterResponse>(characterResponse(ctx))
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
  const layout = characterResponse(ctx).template.layout as SheetLayout
  const set: Partial<typeof characters.$inferInsert> = { updatedAt: new Date() }
  if (body.name !== undefined) {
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
  if (body.name !== undefined || set.portraitUrl === null) {
    void notifyCharacterName(ctx.db, ctx.channel.id)
  }
  return kit.json<CharacterResponse>(characterResponse(ctx, row!))
}

/** Deletes the character (its owner or the Mestre). */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  await ctx.db.delete(characters).where(eq(characters.id, ctx.character.id))
  const auth = publicBlobAuth()
  const images = Object.values(ctx.character.data as CharacterData).filter(isCharacterImage)
  if (auth) for (const url of images) void del(url, auth).catch(() => undefined)
  void notifyCharacter(ctx.db, ctx.character, true)
  void notifyCharacterName(ctx.db, ctx.channel.id)
  return new Response(null, { status: 204, headers: kit.CORS })
}
