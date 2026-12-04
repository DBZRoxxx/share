import { createHash } from 'node:crypto'
import {
  LINK_PREVIEW_DESCRIPTION_MAX,
  LINK_PREVIEW_SITE_MAX,
  LINK_PREVIEW_TITLE_MAX,
  LINK_PREVIEW_URL_MAX,
  type LinkPreview,
} from '@share/shared/link-preview'
import { parseYoutubeLink } from '@share/shared/music'
import { getRedis } from './chat-db'
import { readCapped, safeFetch } from './safe-fetch'

/**
 * Link previews: reads a page's Open Graph / Twitter / HTML metadata.
 *
 *   unfurl:v1:{sha256(url)}   the LinkPreview JSON, or "null" (no preview)
 *   unfurl:img:{imageId}      the image URL behind a proxied image
 *
 * Image URLs never reach the app: it gets an `imageId` and loads the picture
 * through /api/unfurl/image/{imageId}, which only serves ids stored here. So
 * the proxy is not open, and people in a chat never connect to the linked site.
 */

const HTML_MAX_BYTES = 512 * 1024
const PREVIEW_TTL_S = 24 * 3600
const MISS_TTL_S = 3600
export const IMAGE_TTL_S = 7 * 24 * 3600

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
export const imageKey = (id: string) => `unfurl:img:${id}`

/* ------------------------------ Parsing --------------------------------- */

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  szlig: 'ß',
  ordf: 'ª',
  ordm: 'º',
  deg: '°',
  euro: '€',
}
// &aacute; &Atilde; &ccedil; …: a letter and a diacritic.
const DIACRITICS: Record<string, string> = {
  acute: '́',
  grave: '̀',
  circ: '̂',
  tilde: '̃',
  uml: '̈',
  cedil: '̧',
  ring: '̊',
}

/** Decodes HTML character references. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code =
        ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    if (ref in NAMED) return NAMED[ref]!
    const accented = /^([a-z])(acute|grave|circ|tilde|uml|cedil|ring)$/i.exec(ref)
    if (accented) return (accented[1]! + DIACRITICS[accented[2]!]!).normalize('NFC')
    return whole
  })
}

function clean(text: string | undefined, max: number): string | undefined {
  if (!text) return undefined
  const value = decodeEntities(text).replace(/\s+/g, ' ').trim()
  if (!value) return undefined
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value
}

const ATTR_RE = /([^\s=/>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g

function attributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const m of tag.matchAll(ATTR_RE)) {
    const name = m[1]!.toLowerCase()
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? ''
  }
  return attrs
}

/** `<meta>` values by property/name (lowercase); the first one of each wins. */
function metaTags(html: string): Map<string, string> {
  const meta = new Map<string, string>()
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = attributes(m[1]!)
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop)?.toLowerCase()
    const content = attrs.content
    if (key && content !== undefined && !meta.has(key)) meta.set(key, content)
  }
  return meta
}

/** The charset a page declares in `<meta>`, if any. */
export function declaredCharset(html: string): string | undefined {
  for (const m of html.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = attributes(m[1]!)
    if (attrs.charset) return attrs.charset.trim()
    if (attrs['http-equiv']?.toLowerCase() === 'content-type') {
      const match = /charset=([^\s;]+)/i.exec(attrs.content ?? '')
      if (match) return match[1]
    }
  }
  return undefined
}

function absoluteHttpUrl(raw: string | undefined, base: URL): string | undefined {
  if (!raw) return undefined
  try {
    const url = new URL(decodeEntities(raw.trim()), base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    const href = url.href
    return href.length <= LINK_PREVIEW_URL_MAX ? href : undefined
  } catch {
    return undefined
  }
}

export interface PageMeta {
  title?: string
  description?: string
  siteName?: string
  themeColor?: string
  /** Absolute http(s) URL of the page's image. */
  image?: string
  large: boolean
}

/** Preview data from a page's `<head>`; null when it has neither a title nor an image. */
export function parseMeta(html: string, base: URL): PageMeta | null {
  const meta = metaTags(html)
  const pick = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v?.trim())

  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]
  const title = clean(pick('og:title', 'twitter:title') ?? titleTag, LINK_PREVIEW_TITLE_MAX)
  const description = clean(
    pick('og:description', 'twitter:description', 'description'),
    LINK_PREVIEW_DESCRIPTION_MAX,
  )
  const image = absoluteHttpUrl(
    pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'),
    base,
  )
  if (!title && !image) return null

  const siteName =
    clean(pick('og:site_name', 'application-name'), LINK_PREVIEW_SITE_MAX) ??
    base.hostname.replace(/^www\./, '')
  const color = pick('theme-color')?.trim()
  const themeColor = color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : undefined
  const width = Number(pick('og:image:width'))
  const large =
    !!image && (pick('twitter:card') === 'summary_large_image' || (width >= 400 && width > 0))

  return { title, description, siteName, themeColor, image, large }
}

/* ------------------------------ Fetching -------------------------------- */

function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const fromHeader = /charset=([^\s;]+)/i.exec(contentType)?.[1]
  const charset =
    fromHeader ?? declaredCharset(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)))
  try {
    return new TextDecoder(charset?.replace(/["']/g, '') || 'utf-8').decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

async function youtubePreview(url: string, videoId: string): Promise<LinkPreview> {
  const preview: LinkPreview = {
    url,
    siteName: 'YouTube',
    thumb: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    large: true,
    video: true,
  }
  const oembed = `https://www.youtube.com/oembed?${new URLSearchParams({ url, format: 'json' })}`
  const res = await fetch(oembed, { signal: AbortSignal.timeout(5000) }).catch(() => null)
  if (res?.ok) {
    const body = (await res.json().catch(() => null)) as {
      title?: string
      author_name?: string
    } | null
    preview.title = clean(body?.title, LINK_PREVIEW_TITLE_MAX)
    preview.description = clean(body?.author_name, LINK_PREVIEW_DESCRIPTION_MAX)
  }
  return preview
}

async function pagePreview(input: string): Promise<LinkPreview | null> {
  const { response, url } = await safeFetch(input, {
    accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
  })
  const type = response.headers.get('content-type') ?? ''
  if (!response.ok || !/html/i.test(type)) {
    await response.body?.cancel().catch(() => undefined)
    return null
  }
  const html = decodeHtml(await readCapped(response, HTML_MAX_BYTES, '</head>'), type)
  const meta = parseMeta(html, url)
  if (!meta) return null

  const preview: LinkPreview = {
    url: url.href.length <= LINK_PREVIEW_URL_MAX ? url.href : input,
    title: meta.title,
    description: meta.description,
    siteName: meta.siteName,
    themeColor: meta.themeColor,
    large: meta.large,
  }
  const redis = getRedis()
  if (meta.image && redis) {
    const imageId = sha256(meta.image).slice(0, 32)
    await redis.set(imageKey(imageId), meta.image, { ex: IMAGE_TTL_S })
    preview.imageId = imageId
  }
  // Without a title, a preview is only worth showing with its picture.
  return preview.title || preview.imageId ? preview : null
}

/** The preview for a link, from the cache when it was read recently. */
export async function unfurl(url: string): Promise<LinkPreview | null> {
  const redis = getRedis()
  const key = `unfurl:v1:${sha256(url)}`
  const cached = await redis?.get<string>(key).catch(() => null)
  if (typeof cached === 'string') return JSON.parse(cached) as LinkPreview | null

  let preview: LinkPreview | null = null
  try {
    const youtube = parseYoutubeLink(url)
    preview = youtube?.videoId ? await youtubePreview(url, youtube.videoId) : await pagePreview(url)
  } catch (error) {
    console.warn('[unfurl] failed', new URL(url).hostname, (error as Error).message)
  }
  await redis
    ?.set(key, JSON.stringify(preview), { ex: preview ? PREVIEW_TTL_S : MISS_TTL_S })
    .catch(() => undefined)
  return preview
}
