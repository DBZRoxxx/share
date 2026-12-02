import type { ErrorResponse } from '@share/shared'
import { VTT_IMAGE_TYPES, VTT_VIDEO_MAX_BYTES, VTT_VIDEO_TYPES } from '@share/shared/vtt'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { requirePortal } from '@/lib/portals/access'
import { canUploadAssets } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/**
 * Signs the upload of a map or token straight to the private Blob store, at
 * `vtt/<portal>/<asset id>/<file>`. Registering it as an asset comes after
 * (POST ../assets), with what the app measured.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canUploadAssets)
  if (ctx instanceof Response) return ctx
  let body: HandleUploadBody
  try {
    body = (await request.json()) as HandleUploadBody
  } catch {
    return kit.json<ErrorResponse>({ error: 'JSON inválido' }, 400)
  }
  if (body.type !== 'blob.generate-client-token') {
    return kit.json<ErrorResponse>({ error: 'Requisição inválida' }, 400)
  }
  const prefix = `vtt/${ctx.portal.id}/`
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const [, , assetId, name, extra] = pathname.split('/')
        if (
          !pathname.startsWith(prefix) ||
          !/^[0-9a-f-]{36}$/.test(assetId ?? '') ||
          !name ||
          extra !== undefined
        ) {
          throw new Error('Caminho de upload inválido')
        }
        return {
          allowedContentTypes: [...VTT_IMAGE_TYPES, ...VTT_VIDEO_TYPES],
          maximumSizeInBytes: VTT_VIDEO_MAX_BYTES,
          validUntil: Date.now() + 60 * 60_000,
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
