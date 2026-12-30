import type { ErrorResponse } from '@share/shared'
import { del } from '@vercel/blob'
import { and, eq } from 'drizzle-orm'
import { vttAssets, vttScenes } from '@/db/schema'
import { forbidden, requirePortal } from '@/lib/portals/access'
import { canManageMedia, canView } from '@/lib/portals/permissions'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('DELETE', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; aid: string }> }

/**
 * Removes a map or token (who uploaded it, or a Portal admin). Scenes that
 * used it as their map keep their items, without the map; tokens that used
 * it show a placeholder.
 */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, aid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const [asset] = await ctx.db
    .select()
    .from(vttAssets)
    .where(and(eq(vttAssets.id, aid), eq(vttAssets.portalId, ctx.portal.id)))
    .limit(1)
  if (!asset) return kit.json<ErrorResponse>({ error: 'Arquivo não encontrado.' }, 404)
  if (asset.createdBy !== ctx.user.id && !canManageMedia(ctx.membership)) {
    return forbidden(
      kit.CORS,
      'Só quem enviou, ou quem gerencia sons e recursos, apaga este arquivo.',
    )
  }
  const mesas = await ctx.db
    .selectDistinct({ channelId: vttScenes.channelId })
    .from(vttScenes)
    .where(eq(vttScenes.mapAssetId, asset.id))
  await ctx.db.delete(vttAssets).where(eq(vttAssets.id, asset.id))
  void del(asset.pathname).catch(() => undefined)
  // Their scenes lost the map.
  for (const { channelId } of mesas) {
    void publishPortal(ctx.portal.id, { type: 'vtt-scenes', channelId })
  }
  return new Response(null, { status: 204, headers: kit.CORS })
}
