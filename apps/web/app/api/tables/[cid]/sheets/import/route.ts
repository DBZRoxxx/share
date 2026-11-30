import type { ErrorResponse } from '@share/shared'
import {
  buildImportedLayout,
  sheetImportRequestSchema,
  type SheetImportEvent,
} from '@share/shared/sheet-import'
import { canRunTable } from '@share/shared/table'
import { sheetTemplates, tableSheets } from '@/db/schema'
import { getRedis } from '@/lib/chat-db'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { deleteImages, isImportImage, readImage } from '@/lib/sheets/backgrounds'
import { importAvailable, interpretSheet } from '@/lib/sheets/import-ai'
import { tableSheetList, type StoredPdfInfo } from '@/lib/sheets/store'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Claude reads a two-page sheet in about a minute; a dense one takes longer.
export const maxDuration = 300

const kit = routeKit('POST', { limit: 10 })
export const OPTIONS = kit.OPTIONS
const SHEETS_PER_TABLE = 20
const IMPORTS_PER_DAY = 10

type Params = { params: Promise<{ cid: string }> }

/** Counts today's imports of this person; false once over the limit. */
async function withinDailyLimit(userId: string): Promise<boolean> {
  const redis = getRedis()
  if (!redis) return true
  const key = `sheet-import:${userId}:${new Date().toISOString().slice(0, 10)}`
  const count = await redis.incr(key)
  if (count === 1) await redis.expire(key, 86_400)
  return count <= IMPORTS_PER_DAY
}

/**
 * Turns a PDF into a draft sheet of this mesa (Fase 7). The app has already
 * read the PDF and uploaded its pages; Claude says what each field is, and
 * the answer becomes a template of the Portal attached to the mesa. Streams
 * NDJSON (SheetImportEvent) so the app can show the progress.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!canRunTable(ctx.seat)) return forbiddenAtTable(kit.CORS, 'Só o Mestre importa fichas.')
  if (!importAvailable()) {
    return kit.json<ErrorResponse>({ error: 'Importação de PDF indisponível.' }, 503)
  }
  const body = await readBody(request, sheetImportRequestSchema, kit.CORS)
  if (body instanceof Response) return body
  const paths = body.pages.map((p) => p.image)
  if (!paths.every((path, i) => isImportImage(path, body.importId, i))) {
    return kit.json<ErrorResponse>({ error: 'Imagens da importação inválidas.' }, 400)
  }
  if ((await tableSheetList(ctx.db, ctx.channel.id, true)).length >= SHEETS_PER_TABLE) {
    void deleteImages(paths)
    return kit.json<ErrorResponse>({ error: `Uma mesa tem até ${SHEETS_PER_TABLE} fichas.` }, 409)
  }
  if (!(await withinDailyLimit(ctx.user.id))) {
    void deleteImages(paths)
    return kit.json<ErrorResponse>(
      { error: `Você já importou ${IMPORTS_PER_DAY} fichas hoje. Tente amanhã.` },
      429,
    )
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: SheetImportEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        } catch {
          // The app went away; the import still finishes.
        }
      }
      let kept = false
      try {
        const images = await Promise.all(paths.map(readImage))
        send({ step: 'ai', fields: 0 })
        const result = await interpretSheet({
          mode: body.mode,
          pages: body.pages.map((p, i) => ({ width: p.width, height: p.height, jpeg: images[i]! })),
          widgets: body.widgets,
          labels: body.labels,
          onProgress: (fields) => send({ step: 'ai', fields }),
          signal: request.signal,
        })
        send({ step: 'build' })
        const built = buildImportedLayout(body.pages, body.widgets, result)
        if (!built.layout.fields.length) throw new Error('Nenhum campo encontrado nesta ficha.')
        const faithful = body.mode === 'faithful'
        const pdf: StoredPdfInfo = {
          fileName: body.fileName,
          pages: body.pages.length,
          background: faithful,
          system: built.system,
          review: built.review,
          ignored: [],
          formulas: built.formulas,
          declaredBy: ctx.user.id,
          declaredAt: new Date().toISOString(),
        }
        const name =
          (built.system && built.system !== 'Sistema próprio'
            ? built.system
            : body.fileName.replace(/\.pdf$/i, '')
          ).slice(0, 60) || 'Ficha importada'
        const id = crypto.randomUUID()
        await ctx.db.batch([
          ctx.db.insert(sheetTemplates).values({
            id,
            portalId: ctx.portal.id,
            system: 'custom',
            name,
            layout: built.layout,
            origin: 'pdf',
            pdf,
            // A clean sheet keeps the pages too: the review shows them behind the fields.
            backgroundPaths: paths,
            createdBy: ctx.user.id,
          }),
          ctx.db.insert(tableSheets).values({ channelId: ctx.channel.id, templateId: id }),
        ])
        kept = true
        void publishPortal(ctx.portal.id, { type: 'sheets', channelId: ctx.channel.id })
        send({ step: 'done', templateId: id })
      } catch (error) {
        if (!request.signal.aborted) console.error('[sheet import] failed', error)
        send({
          step: 'error',
          error: error instanceof Error ? error.message : 'A importação falhou.',
        })
      } finally {
        if (!kept) void deleteImages(paths)
        try {
          controller.close()
        } catch {
          // Already closed by the app leaving.
        }
      }
    },
  })
  return new Response(stream, {
    headers: {
      ...kit.CORS,
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
