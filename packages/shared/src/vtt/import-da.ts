import { z } from 'zod'
import {
  gridSchema,
  lightDataSchema,
  sceneSettingsSchema,
  wallDataSchema,
  type LightData,
  type VttGrid,
  type VttSceneSettings,
  type WallData,
} from './schema'

/**
 * Maps from Dungeon Alchemist, exported "for Foundry VTT": a JSON with the
 * scene's size and grid, its walls (doors and windows included) and lights,
 * next to the map's image or video (same file name). Walls and lights come
 * in the map's pixels; light radii in grid units.
 */

const n = z.coerce.number()
const LIGHT_MAX = 10_000

export const dungeonAlchemistSchema = z.object({
  name: z.string().default(''),
  width: n.positive(),
  height: n.positive(),
  grid: n.positive(),
  shiftX: n.default(0),
  shiftY: n.default(0),
  gridDistance: n.positive().default(5),
  gridUnits: z.string().default('ft'),
  gridColor: z.string().default('#000000'),
  gridAlpha: n.default(0.2),
  globalLight: z.boolean().default(true),
  darkness: n.default(0),
  walls: z
    .array(
      z.object({
        c: z.tuple([n, n, n, n]),
        move: n.default(1),
        sense: n.default(1),
        // Newer Foundry exports set sight and light apart.
        sight: n.optional(),
        light: n.optional(),
        door: n.default(0),
        ds: n.default(0),
      }),
    )
    .default([]),
  lights: z
    .array(
      z.object({
        x: n,
        y: n,
        dim: n.default(0),
        bright: n.default(0),
        tintColor: z.string().nullable().default(null),
        tintAlpha: n.default(0),
        angle: n.optional(),
        rotation: n.optional(),
      }),
    )
    .default([]),
})

export interface ImportedScene {
  name: string
  width: number
  height: number
  grid: VttGrid
  settings: VttSceneSettings
  walls: WallData[]
  lights: LightData[]
}

const hex = (value: string | null | undefined, fallback: string) =>
  value && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback

/**
 * A Foundry wall sense: the newer numbers (0 none, 10 limited, 20 normal,
 * 30 proximity, 40 distance) or the older `sense` (0 none, 1 normal, 2 limited).
 */
function sense(modern: number | undefined, old: number): WallData['sight'] {
  if (modern !== undefined) {
    return modern >= 40
      ? 'distance'
      : modern >= 30
        ? 'proximity'
        : modern >= 20
          ? 'normal'
          : modern >= 10
            ? 'limited'
            : 'none'
  }
  return old === 0 ? 'none' : old === 2 ? 'limited' : 'normal'
}

/** A Dungeon Alchemist (Foundry) scene as Tavernly's scene, walls and lights. Throws on a bad file. */
export function convertDungeonAlchemist(raw: unknown): ImportedScene {
  const d = dungeonAlchemistSchema.parse(raw)
  const walls = d.walls
    .filter((w) => w.c[0] !== w.c[2] || w.c[1] !== w.c[3])
    .map((w) =>
      wallDataSchema.parse({
        c: w.c,
        move: w.move !== 0 ? 'normal' : 'none',
        sight: sense(w.sight, w.sense),
        light: sense(w.light, w.sense),
        door: w.door === 1 ? 'door' : w.door === 2 ? 'secret' : 'none',
        state: w.ds === 1 ? 'open' : w.ds === 2 ? 'locked' : 'closed',
      }),
    )
  const lights = d.lights
    .filter((l) => l.dim > 0 || l.bright > 0)
    .map((l) => {
      const color = hex(l.tintColor, '#ffffff')
      return lightDataSchema.parse({
        x: l.x,
        y: l.y,
        // Some exports carry a "sun" far bigger than any map: kept at the largest radius.
        bright: Math.min(LIGHT_MAX, l.bright),
        dim: Math.min(LIGHT_MAX, Math.max(l.dim, l.bright)),
        color,
        // White light only brightens; colored light tints a little unless the file says how much.
        intensity: l.tintAlpha > 0 ? Math.min(1, l.tintAlpha) : color === '#ffffff' ? 0 : 0.35,
        angle: l.angle && l.angle > 0 ? Math.min(360, l.angle) : 360,
        direction: l.rotation ? l.rotation + 90 : 0,
      })
    })
  return {
    name: (d.name || 'Mapa').slice(0, 60),
    width: Math.round(d.width),
    height: Math.round(d.height),
    grid: gridSchema.parse({
      type: 'square',
      size: Math.round(d.grid),
      offsetX: d.shiftX,
      offsetY: d.shiftY,
      distance: d.gridDistance,
      units: d.gridUnits.slice(0, 8),
      color: hex(d.gridColor, '#000000'),
      alpha: Math.max(0, Math.min(1, d.gridAlpha)),
    }),
    settings: sceneSettingsSchema.parse({
      darkness: Math.max(0, Math.min(1, d.darkness)),
      globalLight: d.globalLight,
      // These maps are made for line of sight.
      tokenVision: walls.length > 0,
      fog: walls.length > 0,
    }),
    walls,
    lights,
  }
}
