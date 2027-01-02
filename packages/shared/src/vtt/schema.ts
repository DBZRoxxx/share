import { z } from 'zod'

/**
 * The VTT (Fase 8): scenes of a mesa (a map with a grid) and the items on
 * them (tokens now; drawings, areas, walls and lights in the next stages).
 * Coordinates are pixels of the map; sizes of tokens are grid cells.
 */

const uuid = z.string().uuid()
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Cor inválida')
const finite = z.number().finite()

// ── Assets ───────────────────────────────────────────────────────────────────

export const VTT_ASSET_KINDS = ['map', 'token'] as const
export type VttAssetKind = (typeof VTT_ASSET_KINDS)[number]

export const VTT_IMAGE_TYPES = ['image/webp', 'image/png', 'image/jpeg', 'image/gif'] as const
export const VTT_VIDEO_TYPES = ['video/webm', 'video/mp4'] as const
export const VTT_IMAGE_MAX_BYTES = 40 * 1024 * 1024
export const VTT_VIDEO_MAX_BYTES = 200 * 1024 * 1024
/** Images are scaled to fit this (most GPUs take textures up to 8192 px). */
export const VTT_IMAGE_MAX_SIDE = 8192
export const VTT_ASSET_NAME_MAX = 80

export const isVttVideo = (contentType: string) =>
  (VTT_VIDEO_TYPES as readonly string[]).includes(contentType)

export interface VttAsset {
  id: string
  portalId: string
  kind: VttAssetKind
  name: string
  contentType: string
  width: number
  height: number
  bytes: number
  createdBy: string | null
  createdAt: string
}

export interface VttAssetsResponse {
  assets: VttAsset[]
}

/** `POST /api/portals/<pid>/vtt/assets`: an uploaded file becomes an asset. */
export const vttAssetCreateSchema = z.object({
  id: uuid,
  kind: z.enum(VTT_ASSET_KINDS),
  name: z.string().trim().min(1).max(VTT_ASSET_NAME_MAX),
  pathname: z.string().min(1).max(400),
  width: z.number().int().min(1).max(20_000),
  height: z.number().int().min(1).max(20_000),
})
export type VttAssetCreate = z.infer<typeof vttAssetCreateSchema>

/** Where an asset is uploaded: `vtt/<portal>/<asset id>/<file name>`. */
export const vttAssetPath = (portalId: string, assetId: string, fileName: string) =>
  `vtt/${portalId}/${assetId}/${fileName.replace(/[^\w.\- ()]+/g, '_').slice(-80) || 'arquivo'}`

/** `GET /api/portals/<pid>/vtt/urls?ids=…`: signed URLs, by asset id. */
export interface VttUrlsResponse {
  urls: Record<string, string>
  expiresAt: number
}

// ── Scenes ───────────────────────────────────────────────────────────────────

export const gridSchema = z.object({
  type: z.enum(['square', 'none']).default('square'),
  /** One cell, in map pixels. */
  size: z.number().min(16).max(1024).default(100),
  offsetX: finite.min(-1024).max(1024).default(0),
  offsetY: finite.min(-1024).max(1024).default(0),
  /** What one cell measures, in `units`. */
  distance: z.number().positive().max(10_000).default(1.5),
  units: z.string().trim().max(8).default('m'),
  color: hex.default('#000000'),
  alpha: z.number().min(0).max(1).default(0.25),
  /**
   * How a diagonal step counts: `equal` (one cell, like straight), `alternate`
   * (1, 2, 1, 2…: the 5/10 rule) or `euclidean` (the real distance).
   */
  diagonals: z.enum(['equal', 'alternate', 'euclidean']).default('equal'),
})
export type VttGrid = z.infer<typeof gridSchema>

export const sceneSettingsSchema = z.object({
  /**
   * How dark the scene is, 0 (day) to 1 (pitch dark), like Foundry's darkness
   * level: it darkens the map, and lights brighten what they reach.
   */
  darkness: z.number().min(0).max(1).default(0),
  /**
   * Global illumination: tokens see all in their line of sight, lit or not
   * (the map still shows the darkness).
   */
  globalLight: z.boolean().default(true),
  /** Global illumination works only up to this darkness (null: at any darkness). */
  globalLightThreshold: z.number().min(0).max(1).nullable().default(null),
  /** Players see only what their tokens see. */
  tokenVision: z.boolean().default(false),
  /** What was seen stays, dimmed. */
  fog: z.boolean().default(false),
  /** Around the map. */
  background: hex.default('#14100c'),
})
export type VttSceneSettings = z.infer<typeof sceneSettingsSchema>

export const VTT_SCENE_NAME_MAX = 60

export interface VttScene {
  id: string
  channelId: string
  name: string
  mapAssetId: string | null
  width: number
  height: number
  grid: VttGrid
  settings: VttSceneSettings
  active: boolean
  sort: number
  seq: number
  updatedAt: string
}

export interface VttScenesResponse {
  scenes: VttScene[]
}

export const sceneCreateSchema = z.object({
  name: z.string().trim().min(1).max(VTT_SCENE_NAME_MAX),
  mapAssetId: uuid.nullable().default(null),
  /** Without a map: the size of an empty board, in pixels. */
  width: z.number().int().min(200).max(20_000).optional(),
  height: z.number().int().min(200).max(20_000).optional(),
  grid: gridSchema.partial().optional(),
  /** Make it the scene everyone sees. */
  active: z.boolean().default(false),
})
export type SceneCreate = z.infer<typeof sceneCreateSchema>

export const sceneUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(VTT_SCENE_NAME_MAX),
    mapAssetId: uuid.nullable(),
    width: z.number().int().min(200).max(20_000),
    height: z.number().int().min(200).max(20_000),
    grid: gridSchema,
    settings: sceneSettingsSchema,
    /** Only `true`: activating one scene deactivates the others. */
    active: z.literal(true),
    sort: z.number().int(),
  })
  .partial()
export type SceneUpdate = z.infer<typeof sceneUpdateSchema>

// ── Items ────────────────────────────────────────────────────────────────────

export const VTT_ITEM_KINDS = ['token', 'drawing', 'template', 'wall', 'light'] as const
export type VttItemKind = (typeof VTT_ITEM_KINDS)[number]

export const LIGHT_ANIMATIONS = ['none', 'torch', 'pulse', 'flicker'] as const

/** How a light shines, like Foundry's (a light on the map, or one a token carries). */
const lightSettings = {
  /** Radii in scene units: full light within `bright`, half light out to `dim`. */
  bright: z.number().min(0).max(10_000).default(10),
  dim: z.number().min(0).max(10_000).default(20),
  color: hex.default('#ffffff'),
  /** How strongly the color tints what it lights (0: white light). */
  intensity: z.number().min(0).max(1).default(0.3),
  /** How strongly it lights (0.5: normal; below 0 it is a darkness source). */
  luminosity: z.number().min(-1).max(1).default(0.5),
  /** How softly it fades toward its edges (0: hard edges). */
  attenuation: z.number().min(0).max(1).default(0.5),
  /** Beam width in degrees (360: all around) and where it points (a token's: where it faces). */
  angle: z.number().min(1).max(360).default(360),
  direction: finite.min(-720).max(720).default(0),
  animation: z.enum(LIGHT_ANIMATIONS).default('none'),
  /** Animation speed and strength, 1 to 10. */
  speed: z.number().min(1).max(10).default(5),
  strength: z.number().min(1).max(10).default(5),
  /** Stopped by walls (off: shines through them). */
  walls: z.boolean().default(true),
}

/** A light on the map. */
export const lightDataSchema = z.object({
  x: finite.min(-50_000).max(50_000),
  y: finite.min(-50_000).max(50_000),
  ...lightSettings,
  /** Switched off (still on the map for the Mestre). */
  off: z.boolean().default(false),
})
export type LightData = z.infer<typeof lightDataSchema>

/** The light a token carries (a torch, a lantern): none until it has a radius. */
export const tokenLightSchema = z.preprocess(
  (raw) => raw ?? {},
  z.object({
    ...lightSettings,
    bright: lightSettings.bright.removeDefault().default(0),
    dim: lightSettings.dim.removeDefault().default(0),
    color: hex.default('#ffb057'),
    intensity: lightSettings.intensity.removeDefault().default(0.25),
  }),
)
export type TokenLight = z.infer<typeof tokenLightSchema>
/** What a light source and a token's light share (all but where it is). */
export type LightSettings = Omit<LightData, 'x' | 'y' | 'off'>

/**
 * How a token sees, like Foundry's: `basic` vision sees lit places; within
 * `range` it sees without light too (`darkvision`: in grey, like Foundry's
 * darkvision mode).
 */
export const VISION_MODES = ['basic', 'darkvision'] as const

/** Tokens saved with `darkvision` (before the range, angle and mode). */
function upgradeVision(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return {}
  const v = { ...(raw as Record<string, unknown>) }
  if (typeof v.darkvision === 'number' && v.range === undefined) {
    v.range = v.darkvision
    v.mode = v.darkvision > 0 ? 'darkvision' : 'basic'
  }
  delete v.darkvision
  return v
}

export const tokenVisionSchema = z.preprocess(
  upgradeVision,
  z.object({
    enabled: z.boolean().default(true),
    /** Sees without light up to here, in scene units (0: needs light). */
    range: z.number().min(0).max(10_000).default(0),
    /** Field of view in degrees, toward where the token faces. */
    angle: z.number().min(1).max(360).default(360),
    mode: z.enum(VISION_MODES).default('basic'),
  }),
)
export type TokenVision = z.infer<typeof tokenVisionSchema>

export const tokenDataSchema = z.object({
  assetId: uuid.nullable(),
  name: z.string().trim().max(60).default(''),
  /** Top-left corner, in map pixels. */
  x: finite.min(-50_000).max(50_000),
  y: finite.min(-50_000).max(50_000),
  /** Size in grid cells. */
  w: z.number().min(0.25).max(20).default(1),
  h: z.number().min(0.25).max(20).default(1),
  /** Degrees, clockwise (0: the art as drawn, facing down, like Foundry's). */
  rotation: finite.min(-360).max(360).default(0),
  /** Turns toward the mouse cursor while its owner has it selected. */
  faceCursor: z.boolean().default(true),
  /** Drawn as a round piece with a rim (off: the art as it was sent). */
  frame: z.boolean().default(true),
  /** The rim's color (its owner picks it; null: the usual gold). */
  frameColor: hex.nullable().default(null),
  /** Who moves it besides the Mestre. */
  owners: z.array(uuid).max(20).default([]),
  /** The character it stands for (its owner moves it). */
  characterId: uuid.nullable().default(null),
  /** Nobody drags it until unlocked (the Mestre still can from the menu). */
  locked: z.boolean().default(false),
  /** A life bar of its own, for tokens not tied to a character (monsters). */
  bar: z
    .object({
      value: z.number().int().min(-9999).max(99_999),
      max: z.number().int().min(0).max(99_999),
    })
    .nullable()
    .default(null),
  /** What the token sees (for its owners, when the scene uses token vision). */
  vision: tokenVisionSchema,
  /** Light the token carries, toward where it faces. */
  light: tokenLightSchema,
})
export type TokenData = z.infer<typeof tokenDataSchema>

/** How a wall treats sight or light, like Foundry's wall senses. */
export const WALL_SENSES = ['none', 'limited', 'normal', 'proximity', 'distance'] as const
export type WallSense = (typeof WALL_SENSES)[number]
export const WALL_MOVES = ['none', 'normal'] as const
/** Which side a wall blocks from: both, or only what comes from its left or right (from c's first end to its second). */
export const WALL_DIRS = ['both', 'left', 'right'] as const
export const WALL_DOORS = ['none', 'door', 'secret'] as const
export const DOOR_STATES = ['closed', 'open', 'locked'] as const

/** Walls saved before move, sight and light were set apart (move: boolean, sight: 'block'). */
function upgradeWall(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const w = { ...(raw as Record<string, unknown>) }
  if (typeof w.move === 'boolean') w.move = w.move ? 'normal' : 'none'
  if (w.sight === 'block') w.sight = 'normal'
  if (w.light === undefined && typeof w.sight === 'string') w.light = w.sight
  return w
}

/**
 * A wall segment, configured like Foundry's:
 * - `move`: whether tokens pass;
 * - `sight` and `light`: whether it blocks seeing and light, each on its own.
 *   `limited`: only the second one along a line blocks (low walls, terrain);
 *   `proximity`: blocks only sources farther than `threshold` from it
 *   (a window you see through up close); `distance`: the reverse;
 * - `dir`: one-way walls block only from one side;
 * - `door`: a wall that opens (secret: only the Mestre sees it), `state`.
 */
export const wallDataSchema = z.preprocess(
  upgradeWall,
  z.object({
    c: z.tuple([finite, finite, finite, finite]),
    move: z.enum(WALL_MOVES).default('normal'),
    sight: z.enum(WALL_SENSES).default('normal'),
    light: z.enum(WALL_SENSES).default('normal'),
    dir: z.enum(WALL_DIRS).default('both'),
    /** For proximity and distance senses, in scene units. */
    threshold: z.number().min(0).max(10_000).default(0),
    door: z.enum(WALL_DOORS).default('none'),
    state: z.enum(DOOR_STATES).default('closed'),
  }),
)
export type WallData = z.infer<typeof wallDataSchema>

export const DRAWING_SHAPES = ['free', 'rect', 'ellipse', 'polygon', 'text'] as const
export type DrawingShape = (typeof DRAWING_SHAPES)[number]

export const drawingDataSchema = z.object({
  shape: z.enum(DRAWING_SHAPES),
  /** Origin in map pixels: the box's top-left, or the first point of a line or polygon. */
  x: finite.min(-50_000).max(50_000),
  y: finite.min(-50_000).max(50_000),
  /** Box size (rect, ellipse, text). */
  w: finite.min(0).max(50_000).default(0),
  h: finite.min(0).max(50_000).default(0),
  /** Free lines and polygons: x0, y0, x1, y1… relative to the origin. */
  points: z.array(finite.min(-50_000).max(50_000)).max(4000).default([]),
  text: z.string().max(500).default(''),
  fontSize: z.number().min(8).max(400).default(48),
  stroke: hex.default('#e0a43a'),
  strokeWidth: z.number().min(0).max(64).default(6),
  fill: hex.nullable().default(null),
  fillAlpha: z.number().min(0).max(1).default(0.3),
})
export type DrawingData = z.infer<typeof drawingDataSchema>

export const TEMPLATE_SHAPES = ['circle', 'cone', 'ray', 'rect'] as const
export type TemplateShape = (typeof TEMPLATE_SHAPES)[number]

/** An area of effect: a circle, a cone, a line or a square, measured in the scene's units. */
export const templateDataSchema = z.object({
  shape: z.enum(TEMPLATE_SHAPES),
  /** Where it starts, in map pixels. */
  x: finite.min(-50_000).max(50_000),
  y: finite.min(-50_000).max(50_000),
  /** Radius, length or side, in scene units. */
  distance: z.number().positive().max(100_000),
  /** Degrees, clockwise from the right. */
  direction: finite.min(-720).max(720).default(0),
  /** Cone opening, degrees. */
  angle: z.number().min(1).max(360).default(53.13),
  /** Line width, in scene units. */
  width: z.number().positive().max(10_000).default(1.5),
  color: hex.default('#e0a43a'),
})
export type TemplateData = z.infer<typeof templateDataSchema>

/** What each kind of item holds (the next stages add theirs). */
export const itemDataSchemas = {
  token: tokenDataSchema,
  drawing: drawingDataSchema,
  template: templateDataSchema,
  wall: wallDataSchema,
  light: lightDataSchema,
} as const satisfies Partial<Record<VttItemKind, z.ZodType>>

export const vttItemInputSchema = z.discriminatedUnion('kind', [
  z.object({
    id: uuid,
    kind: z.literal('token'),
    data: tokenDataSchema,
    hidden: z.boolean().default(false),
  }),
  z.object({
    id: uuid,
    kind: z.literal('drawing'),
    data: drawingDataSchema,
    hidden: z.boolean().default(false),
  }),
  z.object({
    id: uuid,
    kind: z.literal('template'),
    data: templateDataSchema,
    hidden: z.boolean().default(false),
  }),
  z.object({
    id: uuid,
    kind: z.literal('wall'),
    data: wallDataSchema,
    hidden: z.boolean().default(false),
  }),
  z.object({
    id: uuid,
    kind: z.literal('light'),
    data: lightDataSchema,
    hidden: z.boolean().default(false),
  }),
])
export type VttItemInput = z.infer<typeof vttItemInputSchema>

/** An item as the server stores it and sends it. */
export type VttItem = VttItemInput & {
  ownerId: string | null
  /** The scene's seq when it last changed. */
  seq: number
}

/** What a client learns about an item: the item, or that it is gone (or hidden from them). */
export type VttItemUpdate = VttItem | { id: string; deleted: true; seq: number }

export const isGone = (u: VttItemUpdate): u is { id: string; deleted: true; seq: number } =>
  'deleted' in u

// ── Operations ───────────────────────────────────────────────────────────────

export const VTT_OPS_MAX = 1000

export const vttOpSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('upsert'),
    opId: z.string().min(1).max(64),
    item: vttItemInputSchema,
  }),
  z.object({ type: z.literal('delete'), opId: z.string().min(1).max(64), id: uuid }),
])
export type VttOp = z.infer<typeof vttOpSchema>

export const vttOpsRequestSchema = z.object({
  ops: z.array(vttOpSchema).min(1).max(VTT_OPS_MAX),
})

/** `POST …/items`: what the server did with each operation. */
export interface VttOpsResponse {
  seq: number
  /** The items as they are now, for the operations that were applied. */
  items: VttItemUpdate[]
  rejected: { opId: string; error: string }[]
}

/** `GET …/items?after=<seq>`: what changed since. */
export interface VttItemsResponse {
  seq: number
  items: VttItemUpdate[]
}

// ── Fog ──────────────────────────────────────────────────────────────────────

/** What a person explored of a scene: a small PNG over the whole map. */
export const vttFogSaveSchema = z.object({
  image: z
    .string()
    .max(2_000_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'Imagem inválida'),
})

export interface VttFogResponse {
  image: string | null
}
