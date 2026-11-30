import {
  evaluateSheet,
  type Character,
  type CharacterData,
  type CharacterSummary,
  type SheetLayout,
  type SheetOrigin,
  type SheetTemplate,
  type TableSheet,
} from '@share/shared/sheet'
import type { SheetPdfInfo } from '@share/shared/sheet-import'
import {
  BUILTIN_SHEETS,
  CUSTOM_SHEET_NAME,
  blankSheet,
  isBuiltinSystem,
} from '@share/shared/sheets'
import { and, desc, eq, type SQL } from 'drizzle-orm'
import type { Db } from '@/db'
import {
  channels,
  characters,
  portals,
  sheetTemplates,
  tableSheets,
  users,
  type CharacterRow,
  type SheetTemplateRow,
} from '@/db/schema'

export function toTemplate(row: SheetTemplateRow): SheetTemplate {
  return {
    id: row.id,
    portalId: row.portalId,
    system: row.system,
    name: row.name,
    layout: row.layout as SheetLayout,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
    origin: row.origin as SheetOrigin,
    pdf: pdfInfo(row.pdf),
  }
}

/** What a template stores about its PDF, as the app sees it (no declaration details). */
export function pdfInfo(stored: unknown): SheetPdfInfo | null {
  if (!stored || typeof stored !== 'object') return null
  const { declaredBy: _by, declaredAt: _at, ...info } = stored as StoredPdfInfo
  return info
}

/** The `pdf` column: the info plus who declared they may use the file, and when. */
export type StoredPdfInfo = SheetPdfInfo & { declaredBy: string; declaredAt: string }

export function toCharacter(row: CharacterRow, ownerName: string): Character {
  return {
    id: row.id,
    channelId: row.channelId,
    templateId: row.templateId,
    ownerId: row.ownerId,
    ownerName,
    name: row.name,
    portraitUrl: row.portraitUrl,
    data: row.data as CharacterData,
    status: row.status,
    reviewNote: row.reviewNote,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Inserts for a new mesa: a template per system. A ready-made sheet is attached
 * already published so players can start right away; "Sistema próprio" gets a
 * blank draft for the Mestre to build.
 */
export function seedTableSheets(
  db: Db,
  portalId: string,
  channelId: string,
  systems: string[],
  userId: string,
) {
  return systems.flatMap((system) => {
    const id = crypto.randomUUID()
    if (system === 'custom') {
      // The group's own system: a blank page the Mestre builds, then publishes.
      return [
        db.insert(sheetTemplates).values({
          id,
          portalId,
          system,
          name: CUSTOM_SHEET_NAME,
          layout: blankSheet(),
          origin: 'blank',
          createdBy: userId,
        }),
        db.insert(tableSheets).values({ channelId, templateId: id }),
      ]
    }
    if (!isBuiltinSystem(system)) return []
    const { name, build } = BUILTIN_SHEETS[system]
    const layout = build()
    return [
      db.insert(sheetTemplates).values({ id, portalId, system, name, layout, createdBy: userId }),
      db.insert(tableSheets).values({
        channelId,
        templateId: id,
        state: 'published' as const,
        publishedVersion: 1,
        publishedLayout: layout,
      }),
    ]
  })
}

/**
 * The templates attached to a mesa. Players see published ones only, as
 * published; the Mestre sees every one with its working layout.
 */
export async function tableSheetList(
  db: Db,
  channelId: string,
  asMestre: boolean,
): Promise<TableSheet[]> {
  const rows = await db
    .select({ link: tableSheets, template: sheetTemplates })
    .from(tableSheets)
    .innerJoin(sheetTemplates, eq(sheetTemplates.id, tableSheets.templateId))
    .where(
      asMestre
        ? eq(tableSheets.channelId, channelId)
        : and(eq(tableSheets.channelId, channelId), eq(tableSheets.state, 'published')),
    )
    .orderBy(tableSheets.addedAt)
  return rows.map(({ link, template }) => ({
    template: asMestre ? toTemplate(template) : publishedTemplate(template, link),
    state: link.state,
    publishedVersion: link.publishedVersion,
  }))
}

/** The template as players at a mesa got it (falls back to the working copy). */
export function publishedTemplate(
  template: SheetTemplateRow,
  link: { publishedLayout: unknown; publishedVersion: number | null },
): SheetTemplate {
  const full = toTemplate(template)
  // Players do not need the import's review, only whether the PDF is behind the fields.
  const base = full.pdf
    ? { ...full, pdf: { ...full.pdf, review: {}, ignored: [], formulas: [] } }
    : full
  if (!link.publishedLayout) return base
  return {
    ...base,
    layout: link.publishedLayout as SheetLayout,
    version: link.publishedVersion ?? base.version,
  }
}

/** The seat bar of a character: the template's `seat` resource, if any. */
export function seatBar(layout: SheetLayout, data: CharacterData): CharacterSummary['seat'] {
  const field = layout.fields.find((f) => f.type === 'resource' && f.seat)
  if (!field) return null
  try {
    const n = evaluateSheet(layout, data)
    return { label: field.label, value: n[field.key] ?? 0, max: n[`${field.key}_max`] ?? 0 }
  } catch {
    return null
  }
}

/** Characters (without their data) matching `where`, newest change first. */
export async function characterSummaries(
  db: Db,
  where: SQL | undefined,
): Promise<CharacterSummary[]> {
  const rows = await db
    .select({
      character: characters,
      ownerName: users.nickname,
      template: sheetTemplates,
      publishedLayout: tableSheets.publishedLayout,
      tableName: channels.name,
      portalId: portals.id,
      portalName: portals.name,
    })
    .from(characters)
    .innerJoin(users, eq(users.id, characters.ownerId))
    .innerJoin(sheetTemplates, eq(sheetTemplates.id, characters.templateId))
    .innerJoin(channels, eq(channels.id, characters.channelId))
    .innerJoin(portals, eq(portals.id, channels.portalId))
    .leftJoin(
      tableSheets,
      and(
        eq(tableSheets.channelId, characters.channelId),
        eq(tableSheets.templateId, characters.templateId),
      ),
    )
    .where(where)
    .orderBy(desc(characters.updatedAt))
    .limit(200)
  return rows.map((r) => {
    const { data: _data, ...rest } = toCharacter(r.character, r.ownerName)
    const layout = (r.publishedLayout ?? r.template.layout) as SheetLayout
    return {
      ...rest,
      templateName: r.template.name,
      system: r.template.system,
      seat: seatBar(layout, r.character.data as CharacterData),
      portal: { id: r.portalId, name: r.portalName },
      table: { name: r.tableName },
    }
  })
}
