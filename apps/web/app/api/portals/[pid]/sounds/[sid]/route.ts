import type { ErrorResponse } from '@share/shared'
import { soundUpdateSchema, type PortalSound } from '@share/shared/soundboard'
import { del } from '@vercel/blob'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { portalSounds } from '@/db/schema'
import { forbidden, readBody, requirePortal, type PortalContext } from '@/lib/portals/access'
import { canView } from '@/lib/portals/permissions'
import { canManageSound, toSound } from '@/lib/portals/sounds'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('PATCH, DELETE', { limit: 120 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string; sid: string }> }

const NOT_YOURS = 'Só quem adicionou o som ou um admin do Portal pode mexer nele.'

async function load(ctx: PortalContext, soundId: string) {
  if (!z.uuid().safeParse(soundId).success) return null
  const [row] = await ctx.db
    .select()
    .from(portalSounds)
    .where(and(eq(portalSounds.id, soundId), eq(portalSounds.portalId, ctx.portal.id)))
    .limit(1)
  return row ?? null
}

/** Renames a sound, or changes its emoji or volume. */
export async function PATCH(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, sid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, soundUpdateSchema, kit.CORS)
  if (body instanceof Response) return body
  const sound = await load(ctx, sid)
  if (!sound) return kit.json<ErrorResponse>({ error: 'Som não encontrado.' }, 404)
  if (!canManageSound(ctx, sound)) return forbidden(kit.CORS, NOT_YOURS)
  const [row] = await ctx.db
    .update(portalSounds)
    .set(body)
    .where(eq(portalSounds.id, sound.id))
    .returning()
  if (!row) return kit.json<ErrorResponse>({ error: 'Som não encontrado.' }, 404)
  return kit.json<PortalSound>(toSound(row))
}

/** Removes a sound from the painel, and its file. */
export async function DELETE(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const { pid, sid } = await params
  const ctx = await requirePortal(request, pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const sound = await load(ctx, sid)
  if (!sound) return kit.json<ErrorResponse>({ error: 'Som não encontrado.' }, 404)
  if (!canManageSound(ctx, sound)) return forbidden(kit.CORS, NOT_YOURS)
  await ctx.db.delete(portalSounds).where(eq(portalSounds.id, sound.id))
  void del(sound.pathname).catch(() => undefined)
  return new Response(null, { status: 204, headers: kit.CORS })
}
