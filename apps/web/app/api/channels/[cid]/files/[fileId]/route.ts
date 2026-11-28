import type { ErrorResponse } from '@share/shared'
import { eventIdSchema, type ChatFileUrlResponse } from '@share/shared/chat'
import { issueSignedToken, presignUrl } from '@vercel/blob'
import { metaKey } from '@/lib/chat-plan'
import { requireChannel } from '@/lib/portals/access'
import { getChannelMeta } from '@/lib/portals/channel-db'
import { canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 600 })
export const OPTIONS = kit.OPTIONS
const URL_TTL_MS = 15 * 60_000

type Params = { params: Promise<{ cid: string; fileId: string }> }

/** Short-lived download URL for an attachment of this channel (the store is private). */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, fileId } = await params
  const ctx = await requireChannel(request, cid, kit.CORS, canView, { dm: true })
  if (ctx instanceof Response) return ctx
  if (!eventIdSchema.safeParse(fileId).success) {
    return kit.json<ErrorResponse>({ error: 'Arquivo inválido' }, 400)
  }
  const pathname = (await getChannelMeta(ctx.db, ctx.channel.id, [metaKey.path(fileId)])).get(
    metaKey.path(fileId),
  )
  if (!pathname) return kit.json<ErrorResponse>({ error: 'Arquivo não encontrado' }, 404)

  const expiresAt = Date.now() + URL_TTL_MS
  const signed = await issueSignedToken({ pathname, operations: ['get'], validUntil: expiresAt })
  const { presignedUrl } = await presignUrl(signed, {
    operation: 'get',
    pathname,
    access: 'private',
  })
  return kit.json<ChatFileUrlResponse>({ url: presignedUrl, expiresAt })
}
