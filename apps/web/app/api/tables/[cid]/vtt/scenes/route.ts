import type { ErrorResponse } from '@share/shared'
import {
  gridSchema,
  sceneCreateSchema,
  sceneSettingsSchema,
  type VttScene,
  type VttScenesResponse,
} from '@share/shared/vtt'
import { and, eq } from 'drizzle-orm'
import { vttAssets, vttScenes } from '@/db/schema'
import { readBody } from '@/lib/portals/access'
import { publishPortal } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { forbiddenAtTable, requireTable } from '@/lib/tables/access'
import { sceneList, toScene, viewerOf } from '@/lib/vtt/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS
const SCENES_PER_TABLE = 100

type Params = { params: Promise<{ cid: string }> }

/** The mesa's scenes: every one for the Mestre, the active one for everybody else. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  return kit.json<VttScenesResponse>({
    scenes: await sceneList(ctx.db, ctx.channel.id, viewerOf(ctx).gm),
  })
}

/**
 * A new scene (the Mestre): on a map of the Portal, sized like it, or an
 * empty board. The first scene of a mesa becomes the active one.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requireTable(request, (await params).cid, kit.CORS)
  if (ctx instanceof Response) return ctx
  if (!viewerOf(ctx).gm) return forbiddenAtTable(kit.CORS, 'Só o Mestre cria cenas.')
  const body = await readBody(request, sceneCreateSchema, kit.CORS)
  if (body instanceof Response) return body
  const existing = await sceneList(ctx.db, ctx.channel.id, true)
  if (existing.length >= SCENES_PER_TABLE) {
    return kit.json<ErrorResponse>({ error: `Uma mesa tem até ${SCENES_PER_TABLE} cenas.` }, 409)
  }
  let size = { width: body.width ?? 3000, height: body.height ?? 2000 }
  if (body.mapAssetId) {
    const [map] = await ctx.db
      .select()
      .from(vttAssets)
      .where(and(eq(vttAssets.id, body.mapAssetId), eq(vttAssets.portalId, ctx.portal.id)))
      .limit(1)
    if (!map) return kit.json<ErrorResponse>({ error: 'Mapa não encontrado.' }, 400)
    size = { width: map.width, height: map.height }
  }
  const active = body.active || !existing.some((s) => s.active)
  const values = {
    channelId: ctx.channel.id,
    name: body.name,
    mapAssetId: body.mapAssetId,
    ...size,
    grid: gridSchema.parse(body.grid ?? {}),
    settings: sceneSettingsSchema.parse({}),
    active,
    sort: existing.length,
    createdBy: ctx.user.id,
  }
  const insert = ctx.db.insert(vttScenes).values(values).returning()
  const results = active
    ? await ctx.db.batch([
        ctx.db
          .update(vttScenes)
          .set({ active: false })
          .where(and(eq(vttScenes.channelId, ctx.channel.id), eq(vttScenes.active, true))),
        insert,
      ])
    : [null, await insert]
  const row = results[1]![0]!
  void publishPortal(ctx.portal.id, { type: 'vtt-scenes', channelId: ctx.channel.id })
  return kit.json<VttScene>(toScene(row), 201)
}
