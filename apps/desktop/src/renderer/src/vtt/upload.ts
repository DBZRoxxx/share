import {
  isVttVideo,
  VTT_IMAGE_MAX_BYTES,
  VTT_IMAGE_MAX_SIDE,
  VTT_IMAGE_TYPES,
  VTT_VIDEO_MAX_BYTES,
  VTT_VIDEO_TYPES,
  vttAssetPath,
  type VttAsset,
  type VttAssetKind,
} from '@share/shared/vtt'
import { vttApi } from '@/lib/vtt-api'

/**
 * Sending a map or token to the Portal's library. Images become WebP here
 * (much lighter than the PNGs map makers export), scaled to fit what GPUs
 * draw; GIFs keep their animation and videos go as they are.
 */

export class VttUploadError extends Error {}

const TOKEN_MAX_SIDE = 1024

async function measureVideo(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.src = url
    await new Promise<void>((resolve, reject) => {
      video.addEventListener('loadedmetadata', () => resolve(), { once: true })
      video.addEventListener('error', () => reject(new VttUploadError('Vídeo inválido.')), {
        once: true,
      })
    })
    return { width: video.videoWidth, height: video.videoHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The image as WebP, at most `maxSide` on its longest side. */
async function toWebp(file: File, maxSide: number) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new VttUploadError('Imagem inválida.')
  })
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
  return { blob, width, height }
}

export async function uploadAsset(
  portalId: string,
  kind: VttAssetKind,
  file: File,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<VttAsset> {
  const type = file.type
  const video = isVttVideo(type)
  if (!video && !(VTT_IMAGE_TYPES as readonly string[]).includes(type)) {
    throw new VttUploadError(
      `${file.name}: use uma imagem (WebP, PNG, JPG, GIF)${kind === 'map' ? ' ou um vídeo (WebM, MP4)' : ''}.`,
    )
  }
  if (video && kind === 'token') throw new VttUploadError(`${file.name}: tokens são imagens.`)
  if (video && !(VTT_VIDEO_TYPES as readonly string[]).includes(type)) {
    throw new VttUploadError(`${file.name}: use WebM ou MP4.`)
  }

  let body: Blob = file
  let contentType = type
  let size: { width: number; height: number }
  let fileName = file.name
  if (video) {
    if (file.size > VTT_VIDEO_MAX_BYTES) {
      throw new VttUploadError(
        `${file.name}: o vídeo passa de ${VTT_VIDEO_MAX_BYTES / 1024 / 1024} MB.`,
      )
    }
    size = await measureVideo(file)
  } else if (type === 'image/gif') {
    // Keep the animation: only measured.
    const bitmap = await createImageBitmap(file)
    size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
  } else {
    const converted = await toWebp(file, kind === 'token' ? TOKEN_MAX_SIDE : VTT_IMAGE_MAX_SIDE)
    body = converted.blob
    contentType = 'image/webp'
    size = { width: converted.width, height: converted.height }
    fileName = file.name.replace(/\.[^.]+$/, '') + '.webp'
  }
  if (!video && body.size > VTT_IMAGE_MAX_BYTES) {
    throw new VttUploadError(
      `${file.name}: a imagem passa de ${VTT_IMAGE_MAX_BYTES / 1024 / 1024} MB.`,
    )
  }

  const id = crypto.randomUUID()
  const pathname = await vttApi.uploadFile(
    portalId,
    vttAssetPath(portalId, id, fileName),
    body,
    contentType,
    onProgress,
    signal,
  )
  return vttApi.registerAsset(portalId, {
    id,
    kind,
    name: file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Sem nome',
    pathname,
    width: size.width,
    height: size.height,
  })
}
