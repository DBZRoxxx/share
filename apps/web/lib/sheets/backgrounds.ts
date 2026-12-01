import { del, get, issueSignedToken, presignUrl } from '@vercel/blob'

/**
 * The page images of an imported PDF, in the private Blob store: they are
 * the background of a "ficha fiel" and only reach people of the Portal
 * through short-lived signed URLs.
 */

const URL_TTL_MS = 15 * 60_000

/** An uploaded page image of this import: `sheet-imports/<id>/p<n>-<suffix>.jpg`. */
export function isImportImage(pathname: string, importId: string, page: number): boolean {
  const prefix = `sheet-imports/${importId}/p${page}`
  return pathname.startsWith(prefix) && pathname.endsWith('.jpg') && !pathname.includes('..')
}

export async function readImage(pathname: string): Promise<Uint8Array> {
  const result = await get(pathname, { access: 'private' })
  if (!result || result.statusCode !== 200) {
    throw new Error('Uma página da ficha não chegou ao servidor. Tente de novo.')
  }
  return new Uint8Array(await new Response(result.stream).arrayBuffer())
}

export async function deleteImages(pathnames: string[]): Promise<void> {
  if (!pathnames.length) return
  await del(pathnames).catch((error: unknown) => {
    console.error('[sheet backgrounds] delete failed', error)
  })
}

/** Signed URLs for these private files, and when they stop working. */
export async function signedUrls(
  pathnames: string[],
  ttlMs = URL_TTL_MS,
): Promise<{ urls: string[]; expiresAt: number }> {
  const expiresAt = Date.now() + ttlMs
  const urls = await Promise.all(
    pathnames.map(async (pathname) => {
      const token = await issueSignedToken({ pathname, operations: ['get'], validUntil: expiresAt })
      const { presignedUrl } = await presignUrl(token, {
        operation: 'get',
        pathname,
        access: 'private',
      })
      return presignedUrl
    }),
  )
  return { urls, expiresAt }
}
