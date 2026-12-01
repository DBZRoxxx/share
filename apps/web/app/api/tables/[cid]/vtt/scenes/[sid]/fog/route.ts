import type { ErrorResponse } from '@share/shared'
import { vttFogSaveSchema, type VttFogResponse } from '@share/shared/vtt'
import { and, eq } from 'drizzle-orm'
import { vttFog } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { sceneRow, viewerOf } from '@/lib/vtt/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, PUT, DELETE', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ cid: string; sid: string }> }

const missing = () => kit.json<ErrorResponse>({ error: 'Cena não encontrada.' }, 404)

/** What the caller has explored of the scene (null: nothing yet). */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene) return missing()
  const [row] = await ctx.db
    .select({ image: vttFog.image })
    .from(vttFog)
    .where(and(eq(vttFog.sceneId, scene.id), eq(vttFog.userId, ctx.user.id)))
    .limit(1)
  return kit.json<VttFogResponse>({ image: row?.image ?? null })
}

/** Saves what the caller has explored (their own fog only). */
export async function PUT(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, vttFogSaveSchema, kit.CORS)
  if (body instanceof Response) return body
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene) return missing()
  await ctx.db
    .insert(vttFog)
    .values({ sceneId: scene.id, userId: ctx.user.id, image: body.image })
    .onConflictDoUpdate({
      target: [vttFog.sceneId, vttFog.userId],
      set: { image: body.image, updatedAt: new Date() },
    })
  return new Response(null, { status: 204, headers: kit.CORS })
}

/** The Mestre covers the scene again for everybody. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { cid, sid } = await params
  const ctx = await requireTable(request, cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!viewerOf(ctx).gm) return forbiddenAtTable(kit.CORS, 'Só o Mestre limpa a névoa.')
  const scene = await sceneRow(ctx.db, ctx.channel.id, sid).catch(() => null)
  if (!scene) return missing()
  await ctx.db.delete(vttFog).where(eq(vttFog.sceneId, scene.id))
  void publishPortal(ctx.portal.id, {
    type: 'vtt-fog',
    channelId: ctx.channel.id,
    sceneId: scene.id,
  })
  return new Response(null, { status: 204, headers: kit.CORS })
}
