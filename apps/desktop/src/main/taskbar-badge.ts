import { app, nativeImage, type BrowserWindow, type NativeImage } from 'electron'

/** A badge is a few hundred bytes; anything far bigger is not one. */
const MAX_IMAGE_LENGTH = 64 * 1024
const PNG_DATA_URL = 'data:image/png;base64,'

let count = 0
let image: NativeImage | null = null

/**
 * Keeps the red count of things not seen yet (drawn by the renderer) on the
 * taskbar button. Windows drops the overlay when the window hides to the
 * notification area, so it is put back each time the window shows.
 */
export function setTaskbarBadge(
  win: BrowserWindow | null,
  rawCount: unknown,
  rawImage: unknown,
): void {
  const n =
    typeof rawCount === 'number' && Number.isInteger(rawCount) && rawCount > 0 ? rawCount : 0
  const png =
    n > 0 &&
    typeof rawImage === 'string' &&
    rawImage.startsWith(PNG_DATA_URL) &&
    rawImage.length <= MAX_IMAGE_LENGTH
      ? nativeImage.createFromDataURL(rawImage)
      : null
  count = n
  image = png && !png.isEmpty() ? png : null
  applyTaskbarBadge(win)
}

export function applyTaskbarBadge(win: BrowserWindow | null): void {
  if (process.platform !== 'win32') {
    app.setBadgeCount(count)
    return
  }
  if (!win || win.isDestroyed()) return
  if (count > 0 && image) {
    win.setOverlayIcon(
      image,
      count === 1 ? '1 notificação não vista' : `${count} notificações não vistas`,
    )
  } else {
    win.setOverlayIcon(null, '')
  }
}
