/** Thrown when the file is not an image the browser can read. */
export class InvalidImageError extends Error {
  constructor() {
    super('Imagem inválida.')
  }
}

/**
 * The image (a file, or a frame of a <video>) as WebP (much lighter than PNGs
 * and photos as they come), at most `maxSide` on its longest side. Throws InvalidImageError when it can't be read.
 */
export async function toWebp(file: ImageBitmapSource, maxSide: number, quality = 0.9) {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new InvalidImageError()
  })
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality })
  return { blob, width, height }
}
