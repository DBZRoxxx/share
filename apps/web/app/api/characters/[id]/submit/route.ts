import type { ErrorResponse } from '@share/shared'
import type { CharacterResponse } from '@share/shared/sheet'
import { eq } from 'drizzle-orm'
import { characters } from '@/db/schema'
import { forbidden } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { requireCharacter } from '@/lib/sheets/access'
import { notifyCharacter } from '@/lib/sheets/notify'
import { publishedTemplate, toCharacter } from '@/lib/sheets/store'
import { mestreIds } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/** The owner sends a draft (or a returned character) to the Mestre for approval. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.isOwner) return forbidden(kit.CORS, 'Só o dono envia o personagem.')
  if (ctx.character.status !== 'draft' && ctx.character.status !== 'returned') {
    return kit.json<ErrorResponse>(
      {
        error:
          ctx.character.status === 'pending'
            ? 'Já está com o Mestre.'
            : 'Este personagem já foi aprovado.',
      },
      409,
    )
  }
  if ((await mestreIds(ctx.db, ctx.channel.id)).length === 0) {
    return kit.json<ErrorResponse>({ error: 'A mesa está sem Mestre agora.' }, 409)
  }
  const [row] = await ctx.db
    .update(characters)
    .set({ status: 'pending', updatedAt: new Date() })
    .where(eq(characters.id, ctx.character.id))
    .returning()
  void notifyCharacter(ctx.db, row!)
  return kit.json<CharacterResponse>({
    character: toCharacter(row!, ctx.ownerName),
    template: publishedTemplate(
      ctx.template,
      ctx.link ?? { publishedLayout: null, publishedVersion: null },
    ),
    isMestre: ctx.isMestre,
  })
}
