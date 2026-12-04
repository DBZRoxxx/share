import type { ErrorResponse } from '@share/shared'
import { LINK_PREVIEW_URL_MAX, type LinkPreviewResponse } from '@share/shared/link-preview'
import { requireUser } from '@/lib/auth/require-user'
import { routeKit } from '@/lib/route-kit'
import { unfurl } from '@/lib/unfurl'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 60 })
export const OPTIONS = kit.OPTIONS

function parseUrl(raw: string | null): string | null {
  if (!raw || raw.length > LINK_PREVIEW_URL_MAX) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

/** The preview card for a link sent in a chat: title, description and image. */
export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me

  const url = parseUrl(new URL(request.url).searchParams.get('url'))
  if (!url) return kit.json<ErrorResponse>({ error: 'Link inválido' }, 400)

  return kit.json<LinkPreviewResponse>(await unfurl(url))
}
