import type { ErrorResponse } from '@share/shared'
import type { CharacterResponse } from '@share/shared/sheet'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { getDb } from '@/db'
import {
  characters,
  sheetTemplates,
  tableMembers,
  tableSheets,
  users,
  type CharacterRow,
  type SheetTemplateRow,
} from '@/db/schema'
import { jsonResponse } from '@/lib/http'
import { requirePortal, type PortalContext } from '@/lib/portals/access'
import { canManageMedia, canView } from '@/lib/portals/permissions'
import { requireTable, type TableContext } from '@/lib/tables/access'
import { publishedTemplate, toCharacter } from './store'

const uuid = z.string().uuid()

const missing = (cors: Record<string, string>, error: string) =>
  jsonResponse<ErrorResponse>({ error, code: 'not_found' }, { status: 404, cors })

export type TemplateContext = PortalContext & {
  template: SheetTemplateRow
  /** The creator, a Portal admin, or the Mestre of a mesa that uses it. */
  canEdit: boolean
}

/** A template of a Portal the caller belongs to. */
export async function requireTemplate(
  request: Request,
  templateId: string,
  cors: Record<string, string>,
): Promise<TemplateContext | Response> {
  const db = getDb()
  if (!db)
    return jsonResponse<ErrorResponse>({ error: 'Servidor indisponível.' }, { status: 503, cors })
  if (!uuid.safeParse(templateId).success) return missing(cors, 'Ficha não encontrada.')
  const [template] = await db
    .select()
    .from(sheetTemplates)
    .where(eq(sheetTemplates.id, templateId))
    .limit(1)
  if (!template) return missing(cors, 'Ficha não encontrada.')
  const ctx = await requirePortal(request, template.portalId, cors, canView)
  if (ctx instanceof Response) return ctx
  let canEdit = template.createdBy === ctx.user.id || canManageMedia(ctx.membership)
  if (!canEdit) {
    const [mestreAt] = await ctx.db
      .select({ channelId: tableSheets.channelId })
      .from(tableSheets)
      .innerJoin(
        tableMembers,
        and(
          eq(tableMembers.channelId, tableSheets.channelId),
          eq(tableMembers.userId, ctx.user.id),
        ),
      )
      .where(and(eq(tableSheets.templateId, template.id), eq(tableMembers.tag, 'mestre')))
      .limit(1)
    canEdit = !!mestreAt
  }
  return { ...ctx, template, canEdit }
}

export type CharacterContext = TableContext & {
  character: CharacterRow
  ownerName: string
  template: SheetTemplateRow
  link: { publishedLayout: unknown; publishedVersion: number | null } | null
  isOwner: boolean
  /** The caller is the Mestre of the character's mesa. */
  isMestre: boolean
}

/**
 * A character, for its owner and the Mestre of its mesa only. Anyone else gets
 * the same 404 as an id that does not exist.
 */
export async function requireCharacter(
  request: Request,
  characterId: string,
  cors: Record<string, string>,
): Promise<CharacterContext | Response> {
  const db = getDb()
  if (!db)
    return jsonResponse<ErrorResponse>({ error: 'Servidor indisponível.' }, { status: 503, cors })
  const notFound = () => missing(cors, 'Personagem não encontrado.')
  if (!uuid.safeParse(characterId).success) return notFound()
  const [row] = await db
    .select({ character: characters, ownerName: users.nickname, template: sheetTemplates })
    .from(characters)
    .innerJoin(users, eq(users.id, characters.ownerId))
    .innerJoin(sheetTemplates, eq(sheetTemplates.id, characters.templateId))
    .where(eq(characters.id, characterId))
    .limit(1)
  if (!row) return notFound()
  const ctx = await requireTable(request, row.character.channelId, cors)
  if (ctx instanceof Response) return ctx.status === 404 ? notFound() : ctx
  const isOwner = row.character.ownerId === ctx.user.id
  const isMestre = ctx.seat?.tag === 'mestre'
  if (!isOwner && !isMestre) return notFound()
  const [link] = await db
    .select({
      publishedLayout: tableSheets.publishedLayout,
      publishedVersion: tableSheets.publishedVersion,
    })
    .from(tableSheets)
    .where(
      and(
        eq(tableSheets.channelId, row.character.channelId),
        eq(tableSheets.templateId, row.template.id),
      ),
    )
    .limit(1)
  return { ...ctx, ...row, link: link ?? null, isOwner, isMestre }
}

/** The character (as just written, when given) with the sheet it is drawn on. */
export const characterResponse = (
  ctx: CharacterContext,
  row = ctx.character,
  ownerName = ctx.ownerName,
): CharacterResponse => ({
  character: toCharacter(row, ownerName),
  template: publishedTemplate(
    ctx.template,
    ctx.link ?? { publishedLayout: null, publishedVersion: null },
  ),
  isMestre: ctx.isMestre,
})
