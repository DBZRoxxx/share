import type { ErrorResponse } from '@share/shared'
import { vttOpsRequestSchema, type VttItemsResponse, type VttOpsResponse } from '@share/shared/vtt'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { requireTable } from '@/lib/tables/access'
import { applyOps, itemsAfter, sceneRow, viewerOf } from '@/lib/vtt/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Dragging tokens around sends a batch on every drop; imports send a few big ones.
const kit = routeKit('GET, POST', { limit: 900 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; sid: string }> }

const missing = () => kit.json<ErrorResponse>({ error: 'Cena não encontrada.' }, 404)

/** What changed on the scene after `?after=<seq>` (everything when 0), as the caller may see it. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const viewer = viewerOf(ctx)
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  // Players only look at the active scene.
  if (!scene || (!scene.active && !viewer.gm)) return missing()
  const after = Math.max(0, Number(new URL(request.url).searchParams.get('after')) || 0)
  return kit.json<VttItemsResponse>({
    seq: scene.seq,
    items: await itemsAfter(ctx.db, scene.id, after, viewer.gm),
  })
}

/**
 * Operations on the scene's items, in order. Each is checked on its own: the
 * ones the caller may not do come back as `rejected` and the rest is applied.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const viewer = viewerOf(ctx)
  const body = await readBody(request, vttOpsRequestSchema, kit.CORS)
  if (body instanceof Response) return body
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene || (!scene.active && !viewer.gm)) return missing()
  const result = await applyOps(ctx.db, scene, viewer, body.ops)
  if (result.seq !== scene.seq) {
    void publishPortal(ctx.portal.id, {
      type: 'vtt',
      channelId: ctx.channel.id,
      sceneId: scene.id,
      seq: result.seq,
    })
  }
  return kit.json<VttOpsResponse>(result)
}
