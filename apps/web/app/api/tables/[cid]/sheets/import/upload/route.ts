import type { ErrorResponse } from '@share/shared'
import { PDF_PAGE_IMAGE_MAX_BYTES } from '@share/shared/sheet-import'
import { canRunTable } from '@share/shared/table'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { z } from 'zod'
import { routeKit } from '@/lib/route-kit'
import { importAvailable } from '@/lib/sheets/import-ai'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 30 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/** `sheet-imports/<import id>/p<page>.jpg` (the store adds a random suffix). */
const PATH = /^sheet-imports\/([0-9a-f-]{36})\/p([0-3])\.jpg$/

/**
 * Signs the upload of one page image of a PDF being imported, straight to the
 * private Blob store. Only whoever runs the mesa imports sheets.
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
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return kit.json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }
  if (body.type !== 'blob.generate-client-token') {
    return kit.json<ErrorResponse>({ error: 'Requisição inválida' }, 400)
  }
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const match = PATH.exec(pathname)
        if (!match || !z.string().uuid().safeParse(match[1]).success) {
          throw new Error('Caminho de upload inválido')
        }
        return {
          allowedContentTypes: ['image/jpeg'],
          maximumSizeInBytes: PDF_PAGE_IMAGE_MAX_BYTES,
          addRandomSuffix: true,
          validUntil: Date.now() + 30 * 60_000,
          tokenPayload: ctx.user.id,
        }
      },
    })
    return kit.json(result)
  } catch (error) {
    return kit.json<ErrorResponse>(
      { error: error instanceof Error ? error.message : 'Falha no upload' },
      400,
    )
  }
}
