import { canRunTable } from '@share/shared/table'
import {
  applyOp,
  gridSchema,
  itemDataSchemas,
  moveWalls,
  opProblem,
  sceneSettingsSchema,
  wallsOf,
  type MoveContext,
  type VttAsset,
  type VttAssetKind,
  type VttItem,
  type VttItemUpdate,
  type VttOp,
  type VttOpsResponse,
  type VttScene,
  type VttViewer,
} from '@share/shared/vtt'
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm'
import type { Db } from '@/db'
import {
  vttItems,
  vttScenes,
  type VttAssetRow,
  type VttItemRow,
  type VttSceneRow,
} from '@/db/schema'
import type { TableContext } from '@/lib/tables/access'

/** The caller at a mesa's VTT: the Mestre and mesa admins run it. */
export function viewerOf(ctx: TableContext): VttViewer {
  return { userId: ctx.user.id, gm: canRunTable(ctx.seat) }
}

export function toAsset(row: VttAssetRow): VttAsset {
  return {
    id: row.id,
    portalId: row.portalId,
    kind: row.kind as VttAssetKind,
    name: row.name,
    contentType: row.contentType,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  }
}

export function toScene(row: VttSceneRow): VttScene {
  return {
    id: row.id,
    channelId: row.channelId,
    name: row.name,
    mapAssetId: row.mapAssetId,
    width: row.width,
    height: row.height,
    // Parsing fills in settings added after the scene was made.
    grid: gridSchema.parse(row.grid),
    settings: sceneSettingsSchema.parse(row.settings),
    active: row.active,
    sort: row.sort,
    seq: row.seq,
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Items saved before their settings grew (tokens' vision and light, walls, lights) get the new ones filled in. */
function itemData(row: VttItemRow): unknown {
  const schema = itemDataSchemas[row.kind as keyof typeof itemDataSchemas]
  if (!schema) return row.data
  const parsed = schema.safeParse(row.data)
  return parsed.success ? parsed.data : row.data
}

function toItem(row: VttItemRow): VttItem {
  return {
    id: row.id,
    kind: row.kind,
    data: itemData(row),
    hidden: row.hidden,
    ownerId: row.ownerId,
    seq: row.seq,
  } as VttItem
}

/** An item as this viewer may see it: hidden ones are gone for players. */
function forViewer(item: VttItem | { id: string; seq: number; deleted: true }, gm: boolean) {
  if ('deleted' in item) return item
  return item.hidden && !gm ? { id: item.id, deleted: true as const, seq: item.seq } : item
}

/** The Mestre sees every scene; players only the active one. */
export async function sceneList(db: Db, channelId: string, gm: boolean): Promise<VttScene[]> {
  const rows = await db
    .select()
    .from(vttScenes)
    .where(
      gm
        ? eq(vttScenes.channelId, channelId)
        : and(eq(vttScenes.channelId, channelId), eq(vttScenes.active, true)),
    )
    .orderBy(asc(vttScenes.sort), asc(vttScenes.createdAt))
  return rows.map(toScene)
}

export async function sceneRow(
  db: Db,
  channelId: string,
  sceneId: string,
): Promise<VttSceneRow | null> {
  const [row] = await db
    .select()
    .from(vttScenes)
    .where(and(eq(vttScenes.id, sceneId), eq(vttScenes.channelId, channelId)))
    .limit(1)
  return row ?? null
}

/** Items changed after `after` (all live items when `after` is 0), as the viewer sees them. */
export async function itemsAfter(
  db: Db,
  sceneId: string,
  after: number,
  gm: boolean,
): Promise<VttItemUpdate[]> {
  const rows = await db
    .select()
    .from(vttItems)
    .where(
      after > 0
        ? and(eq(vttItems.sceneId, sceneId), gt(vttItems.seq, after))
        : and(eq(vttItems.sceneId, sceneId), eq(vttItems.deleted, false)),
    )
    .orderBy(desc(vttItems.seq))
  return rows.map((r) =>
    forViewer(r.deleted ? { id: r.id, deleted: true as const, seq: r.seq } : toItem(r), gm),
  )
}

/**
 * Applies a batch of operations in order, each checked against the state the
 * ones before it left. What passes is written with the scene's next seq;
 * what does not is reported back, so the app undoes only that.
 */
export async function applyOps(
  db: Db,
  scene: VttSceneRow,
  viewer: VttViewer,
  ops: VttOp[],
): Promise<VttOpsResponse> {
  const ids = [...new Set(ops.map((op) => (op.type === 'delete' ? op.id : op.item.id)))]
  const rows = await db.select().from(vttItems).where(inArray(vttItems.id, ids))
  const rejected: VttOpsResponse['rejected'] = []
  // An id that already lives in another scene is not this scene's to touch.
  const foreign = new Set(rows.filter((r) => r.sceneId !== scene.id).map((r) => r.id))
  let state = new Map<string, VttItem>(
    rows.filter((r) => r.sceneId === scene.id && !r.deleted).map((r) => [r.id, toItem(r)]),
  )
  const touched = new Set<string>()
  // A player moving a token is checked against the scene's walls.
  let move: MoveContext | undefined
  if (!viewer.gm && ops.some((op) => op.type === 'upsert' && op.item.kind === 'token')) {
    const walls = await db
      .select()
      .from(vttItems)
      .where(
        and(eq(vttItems.sceneId, scene.id), eq(vttItems.kind, 'wall'), eq(vttItems.deleted, false)),
      )
    move = { walls: moveWalls(wallsOf(walls.map(toItem))), cell: gridSchema.parse(scene.grid).size }
  }
  for (const op of ops) {
    const id = op.type === 'delete' ? op.id : op.item.id
    if (foreign.has(id)) {
      rejected.push({ opId: op.opId, error: 'Item inválido.' })
      continue
    }
    const problem = opProblem(viewer, state.get(id) ?? null, op, move)
    if (problem) {
      rejected.push({ opId: op.opId, error: problem })
      continue
    }
    state = applyOp(state, { op, userId: viewer.userId })
    touched.add(id)
  }
  if (!touched.size) return { seq: scene.seq, items: [], rejected }

  const [bumped] = await db
    .update(vttScenes)
    .set({ seq: sql`${vttScenes.seq} + 1`, updatedAt: new Date() })
    .where(eq(vttScenes.id, scene.id))
    .returning({ seq: vttScenes.seq })
  const seq = bumped!.seq
  const now = new Date()
  const written: VttItemUpdate[] = []
  const statements = [...touched].map((id) => {
    const item = state.get(id)
    if (!item) {
      written.push({ id, deleted: true, seq })
      return db
        .update(vttItems)
        .set({ deleted: true, seq, updatedAt: now })
        .where(and(eq(vttItems.id, id), eq(vttItems.sceneId, scene.id)))
    }
    written.push({ ...item, seq })
    return db
      .insert(vttItems)
      .values({
        id,
        sceneId: scene.id,
        kind: item.kind,
        data: item.data,
        hidden: item.hidden,
        ownerId: item.ownerId,
        seq,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: vttItems.id,
        set: { data: item.data, hidden: item.hidden, seq, deleted: false, updatedAt: now },
        setWhere: eq(vttItems.sceneId, scene.id),
      })
  })
  await db.batch(statements as [(typeof statements)[number], ...(typeof statements)[number][]])
  return { seq, items: written.map((w) => forViewer(w, viewer.gm)), rejected }
}
