import type { ErrorResponse } from '@share/shared'
import type { TableDetail } from '@share/shared/table'
import { and, eq, or } from 'drizzle-orm'
import { tableMembers } from '@/db/schema'
import { routeKit } from '@/lib/route-kit'
import { requireCharacter } from '@/lib/sheets/access'
import { notifyCharacterName } from '@/lib/sheets/notify'
import { tableDetail } from '@/lib/tables/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ id: string }> }

/**
 * Puts a character in play: the one on its owner's portrait, and who they speak
 * as in the chat. Its owner or the Mestre (only the Mestre speaks as their own).
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireCharacter(request, (await params).id, kit.CORS)
  if (ctx instanceof Response) return ctx
  const [changed] = await ctx.db
    .update(tableMembers)
    .set({ characterId: ctx.character.id })
    .where(
      and(
        eq(tableMembers.channelId, ctx.channel.id),
        eq(tableMembers.userId, ctx.character.ownerId),
        or(
          eq(tableMembers.tag, 'jogador'),
          and(eq(tableMembers.tag, 'mestre'), eq(tableMembers.userId, ctx.user.id)),
        ),
      ),
    )
    .returning({ userId: tableMembers.userId })
  if (!changed) {
    return kit.json<ErrorResponse>({ error: 'Só fichas de Jogadores entram em jogo.' }, 409)
  }
  void notifyCharacterName(ctx.db, ctx.channel.id)
  return kit.json<TableDetail>(await tableDetail(ctx.db, ctx.channel, ctx.table, ctx.user.id))
}
