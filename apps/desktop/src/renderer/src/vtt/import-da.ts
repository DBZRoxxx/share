import { convertDungeonAlchemist, VTT_OPS_MAX, type VttOp, type VttScene } from '@share/shared/vtt'
import { vttApi } from '@/lib/vtt-api'
import { uploadAsset, VttUploadError } from './upload'

/**
 * Importing maps exported by Dungeon Alchemist for Foundry: each `.json`
 * with the image or video of the same name becomes a scene, already with
 * its grid, darkness, walls, doors, windows and lights.
 */

const MEDIA = /\.(png|jpe?g|webp|gif|webm|mp4)$/i
const base = (name: string) => name.replace(/\.[^.]+$/, '').toLowerCase()

/** The files paired by name: each JSON with its map (unpaired ones are reported). */
export function pairFiles(files: File[]): {
  pairs: { json: File; media: File }[]
  missing: string[]
} {
  const media = new Map(files.filter((f) => MEDIA.test(f.name)).map((f) => [base(f.name), f]))
  const jsons = files.filter((f) => f.name.toLowerCase().endsWith('.json'))
  const pairs: { json: File; media: File }[] = []
  const missing: string[] = []
  for (const json of jsons) {
    const key = base(json.name)
    // "Mapa.json" with "Mapa.jpg", or the only map when there is just one of each.
    const found =
      media.get(key) ??
      (jsons.length === 1 && media.size === 1 ? [...media.values()][0] : undefined)
    if (found) pairs.push({ json, media: found })
    else missing.push(json.name)
  }
  return { pairs, missing }
}

export async function importDungeonAlchemist(
  portalId: string,
  channelId: string,
  pair: { json: File; media: File },
  onStep: (step: string) => void,
): Promise<VttScene> {
  onStep('Lendo o arquivo')
  let converted
  try {
    converted = convertDungeonAlchemist(JSON.parse(await pair.json.text()))
  } catch {
    throw new VttUploadError(`${pair.json.name}: não é um mapa exportado para o Foundry.`)
  }
  onStep('Enviando o mapa')
  const asset = await uploadAsset(portalId, 'map', pair.media)
  onStep('Criando a cena')
  const created = await vttApi.createScene(channelId, {
    name: converted.name,
    mapAssetId: asset.id,
  })
  // The file's own size and grid: walls and lights are placed in its pixels.
  const scene = await vttApi.updateScene(channelId, created.id, {
    width: converted.width,
    height: converted.height,
    grid: converted.grid,
    settings: converted.settings,
  })
  const ops: VttOp[] = [
    ...converted.walls.map((data): VttOp => ({
      type: 'upsert',
      opId: crypto.randomUUID(),
      item: { id: crypto.randomUUID(), kind: 'wall', hidden: false, data },
    })),
    ...converted.lights.map((data): VttOp => ({
      type: 'upsert',
      opId: crypto.randomUUID(),
      item: { id: crypto.randomUUID(), kind: 'light', hidden: false, data },
    })),
  ]
  for (let i = 0; i < ops.length; i += VTT_OPS_MAX) {
    onStep(`Paredes e luzes (${Math.min(i + VTT_OPS_MAX, ops.length)} de ${ops.length})`)
    const res = await vttApi.ops(channelId, scene.id, ops.slice(i, i + VTT_OPS_MAX))
    if (res.rejected.length) throw new VttUploadError(res.rejected[0]!.error)
  }
  return scene
}
