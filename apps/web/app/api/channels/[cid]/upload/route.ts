import type { ErrorResponse } from '@share/shared'
import { ATTACHMENT_MAX, eventIdSchema } from '@share/shared/chat'
import { CHANNEL_FILE_RETENTION_DAYS } from '@share/shared/portal'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { readBody, requireChannel } from '@/lib/portals/access'
import { channelUploadPrefix } from '@/lib/portals/channel-db'
import { canView } from '@/lib/portals/permissions'
import { has, P } from '@share/shared/permissions'
import { routeKit } from '@/lib/route-kit'
import { z } from 'zod'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string }> }

/**
 * Hands the app a short-lived token to upload one attachment straight to the
 * private Blob store. It must land in channels/<channel>/<fileId>/ and expires
 * after CHANNEL_FILE_RETENTION_DAYS; the message itself stays.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireChannel(request, (await params).cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  if (ctx.channel.kind === 'voice') {
    return kit.json<ErrorResponse>({ error: 'Este canal não tem mensagens.' }, 400)
  }
  if (ctx.kind === 'portal' && !has(ctx.perms, P.SEND_MESSAGES | P.ATTACH_FILES)) {
    return kit.json<ErrorResponse>(
      { error: 'Você não pode enviar arquivos neste canal.', code: 'forbidden' },
      403,
    )
  }
  const body = await readBody(
    request,
    z.custom<HandleUploadBody>(
      (v) => (v as HandleUploadBody)?.type === 'blob.generate-client-token',
    ),
    kit.CORS,
  )
  if (body instanceof Response) return body

  const channelId = ctx.channel.id
  try {
    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const [root, channel, fileId, name, extra] = pathname.split('/')
        if (
          root !== 'channels' ||
          channel !== channelId ||
          !eventIdSchema.safeParse(fileId).success ||
          !name ||
          extra !== undefined ||
          !pathname.startsWith(channelUploadPrefix(channelId, fileId!))
        ) {
          throw new Error('Caminho de upload inválido')
        }
        return {
          maximumSizeInBytes: ATTACHMENT_MAX,
          addRandomSuffix: true,
          ttlDays: CHANNEL_FILE_RETENTION_DAYS,
          validUntil: Date.now() + 60 * 60_000,
          tokenPayload: ctx.user.id,
        }
      },
    })
    return kit.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha no upload'
    return kit.json<ErrorResponse>({ error: message }, 400)
  }
}
