import type { ErrorResponse } from '@share/shared'
import type { CharacterData, CharacterResponse, SheetLayout } from '@share/shared/sheet'
import { canPublish } from '@share/shared/table'
import { copy } from '@vercel/blob'
import { eq } from 'drizzle-orm'
import { characters } from '@/db/schema'
import { publicBlobAuth } from '@/lib/public-blob'
import { routeKit } from '@/lib/route-kit'
import { characterResponse, requireCharacter } from '@/lib/sheets/access'
import { copyData, copyName } from '@/lib/sheets/copy'
import { notifyCharacter, notifyCharacterName } from '@/lib/sheets/notify'
import { newStatus, rosterProblem, settleInPlay } from '@/lib/sheets/roster'
import { forbiddenAtTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/** Copies a character, sheet and images included. The copy is the caller's. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canPublish(ctx.seat)) {
    return forbiddenAtTable(kit.CORS, 'Espectadores não criam personagens.')
  }
  const full = await rosterProblem(ctx.db, ctx.channel.id, ctx.user.id, ctx.isMestre)
  if (full) return kit.json<ErrorResponse>({ error: full }, 409)

  const source = ctx.character
  const others = await ctx.db
    .select({ name: characters.name, ownerId: characters.ownerId })
    .from(characters)
    .where(eq(characters.channelId, ctx.channel.id))
  const name = copyName(
    source.name,
    others.filter((c) => c.ownerId === ctx.user.id || ctx.isMestre).map((c) => c.name),
  )
  const id = crypto.randomUUID()
  const auth = publicBlobAuth()
  const data = await copyData(
    source.data as CharacterData,
    { from: source.name, to: name },
    async (key, url) => {
      if (!auth) throw new Error('no public blob store')
      const ext = /\.(png|jpg|webp)$/.exec(new URL(url).pathname)?.[1] ?? 'webp'
      const blob = await copy(url, `characters/${id}/${key}.${ext}`, {
        access: 'public',
        ...auth,
        contentType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
        addRandomSuffix: true,
        cacheControlMaxAge: 31_536_000,
      })
      return blob.url
    },
  )
  const layout = characterResponse(ctx).template.layout as SheetLayout
  const portraitKey = layout.fields.find((f) => f.type === 'image')?.key
  const portrait = portraitKey ? data[portraitKey] : undefined
  const [created] = await ctx.db
    .insert(characters)
    .values({
      id,
      channelId: source.channelId,
      templateId: source.templateId,
      ownerId: ctx.user.id,
      name,
      data,
      portraitUrl: typeof portrait === 'string' && portrait ? portrait : null,
      status: newStatus(ctx.isMestre),
    })
    .returning()
  await settleInPlay(ctx.db, ctx.channel.id, ctx.user.id, id)
  void notifyCharacter(ctx.db, created!)
  void notifyCharacterName(ctx.db, ctx.channel.id)
  return kit.json<CharacterResponse>(characterResponse(ctx, created!, ctx.user.nickname), 201)
}
