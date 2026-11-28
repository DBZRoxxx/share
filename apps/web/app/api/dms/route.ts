import type { ErrorResponse } from '@share/shared'
import { openWhisperSchema, type DmsResponse, type DmThread } from '@share/shared/social'
import { requireUser } from '@/lib/auth/require-user'
import { readBody } from '@/lib/portals/access'
import { publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'
import { listDms, openDm } from '@/lib/social/dms'
import { canWhisper } from '@/lib/social/friendship'
import { mutualPortalIds, pairFacts } from '@/lib/social/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 120 })
export const OPTIONS = kit.OPTIONS

export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  return kit.json<DmsResponse>({ threads: await listDms(me.db, me.user.id) })
}

/** Opens (or creates) the Sussurro with someone: companheiros and Portal mates only. */
export async function POST(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const body = await readBody(request, openWhisperSchema, kit.CORS)
  if (body instanceof Response) return body
  if (body.userId === me.user.id) {
    return kit.json<ErrorResponse>({ error: 'Esse é você.', code: 'self' }, 400)
  }
  const [facts, mutual] = await Promise.all([
    pairFacts(me.db, me.user.id, body.userId),
    mutualPortalIds(me.db, me.user.id, body.userId),
  ])
  const allowed = canWhisper({
    friends: facts.row?.status === 'accepted',
    sharePortal: mutual.length > 0,
    blocked: facts.iBlocked || facts.blockedMe,
  })
  if (!allowed) {
    return kit.json<ErrorResponse>(
      {
        error: 'Sussurros são para companheiros e para quem está num Portal com você.',
        code: 'not_allowed',
      },
      403,
    )
  }
  const channelId = await openDm(me.db, me.user.id, body.userId)
  await Promise.all([me.user.id, body.userId].map((id) => publishUser(id, { type: 'dms' })))
  const thread = (await listDms(me.db, me.user.id)).find((t) => t.channelId === channelId)
  return kit.json<DmThread>(thread!)
}
