import type { ErrorResponse } from '@share/shared'
import { characterOwnerSchema, type CharacterResponse } from '@share/shared/sheet'
import { and, eq } from 'drizzle-orm'
import { characters, tableMembers } from '@/db/schema'
import { forbidden, readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { characterResponse, requireCharacter } from '@/lib/sheets/access'
import { notifyCharacter, notifyCharacterGone, notifyCharacterName } from '@/lib/sheets/notify'
import { handTokens, newStatus, playerAt, settleInPlay } from '@/lib/sheets/roster'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/** The Mestre hands a character to a Jogador of the mesa, or takes it for themselves. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!ctx.isMestre) return forbidden(kit.CORS, 'Só o Mestre passa fichas para os outros.')
  const body = await readBody(request, characterOwnerSchema, kit.CORS)
  if (body instanceof Response) return body
  const { id, channelId, ownerId: before } = ctx.character
  if (body.userId === before) return kit.json<CharacterResponse>(characterResponse(ctx))
  const owner =
    body.userId === ctx.user.id
      ? { id: ctx.user.id, nickname: ctx.user.nickname }
      : await playerAt(ctx.db, channelId, body.userId)
  if (!owner) return kit.json<ErrorResponse>({ error: 'Escolha um Jogador da mesa.' }, 400)

  const [[row]] = await ctx.db.batch([
    ctx.db
      .update(characters)
      .set({ ownerId: owner.id, status: newStatus(true), reviewNote: '', updatedAt: new Date() })
      .where(eq(characters.id, id))
      .returning(),
    // Whoever had it no longer has it in play.
    ctx.db
      .update(tableMembers)
      .set({ characterId: null })
      .where(and(eq(tableMembers.channelId, channelId), eq(tableMembers.characterId, id))),
  ])
  await settleInPlay(ctx.db, channelId, owner.id, id)
  const scenes = await handTokens(ctx.db, channelId, id, owner.id)
  if (before !== ctx.user.id) void notifyCharacterGone(before, ctx.character)
  void notifyCharacter(ctx.db, row!)
  void notifyCharacterName(ctx.db, channelId)
  for (const scene of scenes) {
    void publishPortal(ctx.portal.id, {
      type: 'vtt',
      channelId,
      sceneId: scene.id,
      seq: scene.seq,
    })
  }
  return kit.json<CharacterResponse>(characterResponse(ctx, row!, owner.nickname))
}
