import { z } from 'zod'

/**
 * Link previews (Open Graph "unfurls") shown under chat messages. The web app
 * reads the page (apps/web/app/api/unfurl) so the desktop app never fetches
 * third-party pages or images itself.
 */

/** http(s) links in message text. The last character can't be punctuation. */
export const URL_RE = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/gi

export const LINK_PREVIEW_URL_MAX = 2000
export const LINK_PREVIEW_TITLE_MAX = 300
export const LINK_PREVIEW_DESCRIPTION_MAX = 500
export const LINK_PREVIEW_SITE_MAX = 100

export const linkPreviewSchema = z.object({
  /** The page's URL after redirects (or its og:url). */
  url: z.string().url().max(LINK_PREVIEW_URL_MAX),
  title: z.string().max(LINK_PREVIEW_TITLE_MAX).optional(),
  description: z.string().max(LINK_PREVIEW_DESCRIPTION_MAX).optional(),
  siteName: z.string().max(LINK_PREVIEW_SITE_MAX).optional(),
  /** CSS color from `<meta name="theme-color">`. */
  themeColor: z
    .string()
    .regex(/^#[0-9a-f]{3,8}$/i)
    .optional(),
  /** Show the image wide, below the text, rather than as a small thumbnail. */
  large: z.boolean(),
  /** An image the app may load directly (YouTube thumbnails, allowed by its CSP). */
  thumb: z.string().url().optional(),
  /** An image the web app proxies: GET /api/unfurl/image/{imageId}. */
  imageId: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional(),
  /** A YouTube video: the card shows a play badge on its image. */
  video: z.boolean().optional(),
})
export type LinkPreview = z.infer<typeof linkPreviewSchema>

/** GET /api/unfurl?url= → the preview, or `null` when the page has none. */
export type LinkPreviewResponse = LinkPreview | null

/** The first link in a message, the one that gets a preview. */
export function firstPreviewUrl(text: string | undefined | null): string | null {
  if (!text || !text.includes('http')) return null
  const match = new RegExp(URL_RE.source, 'i').exec(text)
  if (!match) return null
  const url = match[1]!
  if (url.length > LINK_PREVIEW_URL_MAX) return null
  try {
    new URL(url)
  } catch {
    return null
  }
  return url
}
