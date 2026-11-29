import type { CharactersResponse } from '@share/shared/sheet'
import { eq } from 'drizzle-orm'
import { characters } from '@/db/schema'
import { requireUser } from '@/lib/auth/require-user'
import { routeKit } from '@/lib/route-kit'
import { characterSummaries } from '@/lib/sheets/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET', { limit: 120 })
export const OPTIONS = kit.OPTIONS

/** Every character of the caller, at every mesa, with its Portal and mesa. */
export async function GET(request: Request) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  return kit.json<CharactersResponse>({
    characters: await characterSummaries(me.db, eq(characters.ownerId, me.user.id)),
  })
}
