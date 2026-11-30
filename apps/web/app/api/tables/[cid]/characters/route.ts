import type { ErrorResponse } from '@share/shared'
import {
  characterCreateSchema,
  initialData,
  type CharacterResponse,
  type CharactersResponse,
  type SheetLayout,
} from '@share/shared/sheet'
import { and, eq } from 'drizzle-orm'
import { characters, sheetTemplates, tableSheets } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { routeKit } from '@/lib/route-kit'
import { notifyCharacter, notifyCharacterName } from '@/lib/sheets/notify'
import { characterSummaries, publishedTemplate, toCharacter } from '@/lib/sheets/store'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** The mesa's characters: every one for the Mestre, only their own for anyone else. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const atTable = eq(characters.channelId, ctx.channel.id)
  return kit.json<CharactersResponse>({
    characters: await characterSummaries(
      ctx.db,
      ctx.seat?.tag === 'mestre' ? atTable : and(atTable, eq(characters.ownerId, ctx.user.id)),
    ),
  })
}

/** Creates the caller's character from a published sheet (one per sheet at each mesa). */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (ctx.seat?.tag !== 'jogador' && ctx.seat?.tag !== 'mestre') {
    return forbiddenAtTable(
      kit.CORS,
      'Espectadores não criam personagens. Peça ao Mestre um lugar de Jogador.',
    )
  }
  const body = await readBody(request, characterCreateSchema, kit.CORS)
  if (body instanceof Response) return body
  const [row] = await ctx.db
    .select({ template: sheetTemplates, link: tableSheets })
    .from(tableSheets)
    .innerJoin(sheetTemplates, eq(sheetTemplates.id, tableSheets.templateId))
    .where(
      and(
        eq(tableSheets.channelId, ctx.channel.id),
        eq(tableSheets.templateId, body.templateId),
        eq(tableSheets.state, 'published'),
      ),
    )
    .limit(1)
  if (!row) return kit.json<ErrorResponse>({ error: 'Esta ficha não está publicada na mesa.' }, 400)
  const template = publishedTemplate(row.template, row.link)
  const data = initialData(template.layout as SheetLayout)
  if (template.layout.fields.some((f) => f.key === 'nome' && f.type === 'text'))
    data.nome = body.name

  const [created] = await ctx.db
    .insert(characters)
    .values({
      channelId: ctx.channel.id,
      templateId: body.templateId,
      ownerId: ctx.user.id,
      name: body.name,
      data,
    })
    .onConflictDoNothing()
    .returning()
  if (!created) {
    return kit.json<ErrorResponse>(
      { error: 'Você já tem um personagem com esta ficha nesta mesa.' },
      409,
    )
  }
  void notifyCharacter(ctx.db, created)
  void notifyCharacterName(ctx.db, ctx.channel.id)
  return kit.json<CharacterResponse>(
    {
      character: toCharacter(created, ctx.user.nickname),
      template,
      isMestre: ctx.seat.tag === 'mestre',
    },
    201,
  )
}
