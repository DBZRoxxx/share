import type { ErrorResponse } from '@share/shared'
import { sceneUpdateSchema, type VttScene } from '@share/shared/vtt'
import { and, eq, ne } from 'drizzle-orm'
import { vttAssets, vttScenes } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { sceneRow, toScene, viewerOf } from '@/lib/vtt/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; sid: string }> }

const missing = () => kit.json<ErrorResponse>({ error: 'Cena não encontrada.' }, 404)

/** Name, map, grid and settings, or making it the scene everyone sees (the Mestre). */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!viewerOf(ctx).gm) return forbiddenAtTable(kit.CORS, 'Só o Mestre muda as cenas.')
  const body = await readBody(request, sceneUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene) return missing()
  if (body.mapAssetId) {
    const [map] = await ctx.db
      .select({ id: vttAssets.id })
      .from(vttAssets)
      .where(and(eq(vttAssets.id, body.mapAssetId), eq(vttAssets.portalId, ctx.portal.id)))
      .limit(1)
    if (!map) return kit.json<ErrorResponse>({ error: 'Mapa não encontrado.' }, 400)
  }
  const { active, ...rest } = body
  const update = ctx.db
    .update(vttScenes)
    .set({ ...rest, ...(active ? { active: true } : {}), updatedAt: new Date() })
    .where(eq(vttScenes.id, scene.id))
    .returning()
  const results = active
    ? await ctx.db.batch([
        ctx.db
          .update(vttScenes)
          .set({ active: false })
          .where(and(eq(vttScenes.channelId, ctx.channel.id), ne(vttScenes.id, scene.id))),
        update,
      ])
    : [null, await update]
  void publishPortal(ctx.portal.id, { type: 'vtt-scenes', channelId: ctx.channel.id })
  return kit.json<VttScene>(toScene(results[1]![0]!))
}

/** Removes a scene and everything on it (the Mestre). */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!viewerOf(ctx).gm) return forbiddenAtTable(kit.CORS, 'Só o Mestre apaga cenas.')
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene) return missing()
  await ctx.db.delete(vttScenes).where(eq(vttScenes.id, scene.id))
  void publishPortal(ctx.portal.id, { type: 'vtt-scenes', channelId: ctx.channel.id })
  return new Response(null, { status: 204, headers: kit.CORS })
}
