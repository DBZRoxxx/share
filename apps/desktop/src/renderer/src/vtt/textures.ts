import { isVttVideo, type VttAsset } from '@share/shared/vtt'
import { Texture } from 'pixi.js'
import { vttApi } from '@/lib/vtt-api'

/**
 * Textures of maps and tokens. The private store hands signed URLs (12 h);
 * they are asked in batches, kept until shortly before they expire, and each
 * file is downloaded once per app run. Video maps play muted, in a loop.
 */

const URL_MARGIN_MS = 10 * 60_000

const urls = new Map<string, { url: string; expiresAt: number }>()
const textures = new Map<string, Promise<Texture | null>>()
const waiting = new Map<string, { portalId: string; resolve: (url: string | null) => void }[]>()
let batch: ReturnType<typeof setTimeout> | null = null

/** The signed URL of an asset (asked together with any others in the same tick). */
export function urlOf(portalId: string, assetId: string): Promise<string | null> {
  const known = urls.get(assetId)
  if (known && known.expiresAt - URL_MARGIN_MS > Date.now()) return Promise.resolve(known.url)
  return new Promise((resolve) => {
    const list = waiting.get(assetId) ?? []
    list.push({ portalId, resolve })
    waiting.set(assetId, list)
    batch ??= setTimeout(() => void askUrls(), 0)
  })
}

async function askUrls() {
  batch = null
  const asked = new Map(waiting)
  waiting.clear()
  const byPortal = new Map<string, string[]>()
  for (const [assetId, list] of asked) {
    const portalId = list[0]!.portalId
    byPortal.set(portalId, [...(byPortal.get(portalId) ?? []), assetId])
  }
  for (const [portalId, ids] of byPortal) {
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      try {
        const res = await vttApi.urls(portalId, chunk)
        for (const id of chunk) {
          const url = res.urls[id] ?? null
          if (url) urls.set(id, { url, expiresAt: res.expiresAt })
          for (const w of asked.get(id) ?? []) w.resolve(url)
        }
      } catch (error) {
        console.warn('[vtt] urls not loaded', error)
        for (const id of chunk) for (const w of asked.get(id) ?? []) w.resolve(null)
      }
    }
  }
}

async function loadImage(url: string): Promise<Texture> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const bitmap = await createImageBitmap(await res.blob())
  return Texture.from(bitmap)
}

async function loadVideo(url: string): Promise<Texture> {
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.muted = true
  video.loop = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  await new Promise<void>((resolve, reject) => {
    video.addEventListener('canplay', () => resolve(), { once: true })
    video.addEventListener('error', () => reject(new Error('vídeo não carregou')), { once: true })
  })
  void video.play().catch(() => undefined)
  return Texture.from(video)
}

/** The texture of an asset (null when it cannot be loaded). Same promise for every caller. */
export function textureOf(portalId: string, asset: Pick<VttAsset, 'id' | 'contentType'>) {
  let pending = textures.get(asset.id)
  if (!pending) {
    pending = urlOf(portalId, asset.id)
      .then((url) => {
        if (!url) return null
        return isVttVideo(asset.contentType) ? loadVideo(url) : loadImage(url)
      })
      .catch((error: unknown) => {
        console.warn('[vtt] texture not loaded', asset.id, error)
        textures.delete(asset.id)
        return null
      })
    textures.set(asset.id, pending)
  }
  return pending
}

/** Forgets an asset's texture (it was deleted or replaced). */
export function forgetTexture(assetId: string) {
  const pending = textures.get(assetId)
  textures.delete(assetId)
  urls.delete(assetId)
  void pending?.then((t) => t?.destroy(true))
}
