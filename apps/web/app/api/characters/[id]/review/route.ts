import type { ErrorResponse } from '@share/shared'
import { characterReviewSchema, type CharacterResponse } from '@share/shared/sheet'
import { eq } from 'drizzle-orm'
import { characters } from '@/db/schema'
import { forbidden, readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { requireCharacter } from '@/lib/sheets/access'
import { notifyCharacter } from '@/lib/sheets/notify'
import { publishedTemplate, toCharacter } from '@/lib/sheets/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/** The Mestre approves a character waiting for them, or returns it with a note. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.isMestre) return forbidden(kit.CORS, 'Só o Mestre aprova personagens.')
  const body = await readBody(request, characterReviewSchema, kit.CORS)
  if (body instanceof Response) return body
  if (ctx.character.status !== 'pending') {
    return kit.json<ErrorResponse>({ error: 'Este personagem não está esperando aprovação.' }, 409)
  }
  if (body.action === 'return' && !body.note) {
    return kit.json<ErrorResponse>({ error: 'Diga o que precisa mudar.' }, 400)
  }
  const [row] = await ctx.db
    .update(characters)
    .set({
      status: body.action === 'approve' ? 'approved' : 'returned',
      reviewNote: body.note,
      updatedAt: new Date(),
    })
    .where(eq(characters.id, ctx.character.id))
    .returning()
  void notifyCharacter(ctx.db, row!)
  return kit.json<CharacterResponse>({
    character: toCharacter(row!, ctx.ownerName),
    template: publishedTemplate(
      ctx.template,
      ctx.link ?? { publishedLayout: null, publishedVersion: null },
    ),
    isMestre: true,
  })
}
