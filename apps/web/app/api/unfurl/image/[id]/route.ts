import type { ErrorResponse } from '@share/shared'
import { getRedis } from '@/lib/chat-db'
import { routeKit } from '@/lib/route-kit'
import { readCapped, safeFetch } from '@/lib/safe-fetch'
import { imageKey } from '@/lib/unfurl'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// A chat full of links loads many of these at once.
const kit = routeKit('GET', { limit: 300 })
export const OPTIONS = kit.OPTIONS

const IMAGE_MAX_BYTES = 5 * 1024 * 1024
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif'])

type Params = { params: Promise<{ id: string }> }

/**
 * The image of a link preview, fetched here so people in a chat never connect
 * to the linked site. Only ids that /api/unfurl stored are served.
 */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited

  const { id } = await params
  if (!/^[a-f0-9]{32}$/.test(id)) return kit.json<ErrorResponse>({ error: 'Não encontrada' }, 404)
  const source = await getRedis()
    ?.get<string>(imageKey(id))
    .catch(() => null)
  if (!source) return kit.json<ErrorResponse>({ error: 'Não encontrada' }, 404)

  try {
    const { response } = await safeFetch(source, {
      accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9',
      timeoutMs: 8000,
    })
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!response.ok || !IMAGE_TYPES.has(type)) {
      await response.body?.cancel().catch(() => undefined)
      return kit.json<ErrorResponse>({ error: 'Imagem indisponível' }, 502)
    }
    const bytes = await readCapped(response, IMAGE_MAX_BYTES)
    return new Response(bytes, {
      headers: {
        ...kit.CORS,
        'Content-Type': type,
        'Content-Length': String(bytes.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
        // The id is a hash of the image URL, so the bytes behind it rarely change.
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, immutable',
      },
    })
  } catch (error) {
    console.warn('[unfurl/image] failed', (error as Error).message)
    return kit.json<ErrorResponse>({ error: 'Imagem indisponível' }, 502)
  }
}
