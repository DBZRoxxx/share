import { hueFor, initials } from './utils'

const cache = new Map<string, string>()

/**
 * The person's avatar (initials on their color, as in the room) as a PNG
 * data URL, for places that need an image, like Windows notifications.
 */
export function avatarImage(seed: string, name: string, size = 128): string {
  const key = `${seed}|${name}|${size}`
  const hit = cache.get(key)
  if (hit) return hit

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const hue = hueFor(seed)
  const gradient = ctx.createLinearGradient(0, 0, size, size)
  gradient.addColorStop(0, `hsl(${hue} 70% 58%)`)
  gradient.addColorStop(1, `hsl(${(hue + 40) % 360} 65% 45%)`)
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = `600 ${Math.round(size * 0.4)}px "Segoe UI Variable Text", "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(initials(name || '?'), size / 2, size / 2 + size * 0.03)

  const url = canvas.toDataURL('image/png')
  cache.set(key, url)
  return url
}

const photos = new Map<string, Promise<string | null>>()
const PHOTO_TIMEOUT_MS = 2000

/**
 * The person's profile photo, cropped round, as a PNG data URL (Windows
 * notifications only take data URLs, and the main process can't read WebP).
 * Null when it doesn't load in time or its host doesn't allow CORS.
 */
export function avatarPhotoImage(url: string, size = 128): Promise<string | null> {
  const key = `${url}|${size}`
  const hit = photos.get(key)
  if (hit) return hit

  const promise = new Promise<string | null>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    const timer = setTimeout(() => resolve(null), PHOTO_TIMEOUT_MS)
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    img.onload = () => {
      clearTimeout(timer)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx || !img.naturalWidth || !img.naturalHeight) return resolve(null)
        ctx.beginPath()
        ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
        ctx.clip()
        // Cover: the centered square of the photo.
        const side = Math.min(img.naturalWidth, img.naturalHeight)
        const sx = (img.naturalWidth - side) / 2
        const sy = (img.naturalHeight - side) / 2
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
        resolve(canvas.toDataURL('image/png'))
      } catch {
        // A tainted canvas (no CORS) refuses toDataURL.
        resolve(null)
      }
    }
    img.src = url
  })
  photos.set(key, promise)
  // A failure may be passing (offline): let the next notification try again.
  void promise.then((result) => {
    if (!result) photos.delete(key)
  })
  return promise
}
