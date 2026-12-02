import type { ErrorResponse } from '@share/shared'
import {
  SOUND_MAX_BYTES,
  SOUND_TYPES,
  SOUNDS_PER_PORTAL,
  soundCreateSchema,
  type PortalSound,
  type SoundsResponse,
} from '@share/shared/soundboard'
import { del, head } from '@vercel/blob'
import { asc, count, eq } from 'drizzle-orm'
import { portalSounds } from '@/db/schema'
import { readBody, requirePortal } from '@/lib/portals/access'
import { canUploadSounds, canView } from '@/lib/portals/permissions'
import { toSound } from '@/lib/portals/sounds'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 240 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** The Portal's painel de sons, oldest first (the order of the buttons). */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const rows = await ctx.db
    .select()
    .from(portalSounds)
    .where(eq(portalSounds.portalId, ctx.portal.id))
    .orderBy(asc(portalSounds.createdAt))
    .limit(SOUNDS_PER_PORTAL)
  return kit.json<SoundsResponse>({ sounds: rows.map(toSound) })
}

/**
 * An uploaded file becomes a sound of the Portal. The store says what it
 * really is (type and size); the length is what the app measured when it
 * decoded the file (every app also stops a sound at the maximum length).
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canUploadSounds)
  if (ctx instanceof Response) return ctx
  const body = await readBody(request, soundCreateSchema, kit.CORS)
  if (body instanceof Response) return body
  if (!body.pathname.startsWith(`sounds/${ctx.portal.id}/${body.id}/`)) {
    return kit.json<ErrorResponse>({ error: 'Arquivo inválido.' }, 400)
  }
  const drop = () => void del(body.pathname).catch(() => undefined)

  const [{ total } = { total: 0 }] = await ctx.db
    .select({ total: count() })
    .from(portalSounds)
    .where(eq(portalSounds.portalId, ctx.portal.id))
  if (total >= SOUNDS_PER_PORTAL) {
    drop()
    return kit.json<ErrorResponse>(
      { error: `O Portal já tem ${SOUNDS_PER_PORTAL} sons. Apague algum para adicionar outro.` },
      409,
    )
  }

  const blob = await head(body.pathname).catch(() => null)
  if (!blob) return kit.json<ErrorResponse>({ error: 'O arquivo não chegou ao servidor.' }, 400)
  const problem = !(SOUND_TYPES as readonly string[]).includes(blob.contentType)
    ? 'Use um áudio MP3, OGG, WAV, WebM, M4A ou FLAC.'
    : blob.size > SOUND_MAX_BYTES
      ? `O arquivo passa de ${SOUND_MAX_BYTES / 1024 / 1024} MB.`
      : null
  if (problem) {
    drop()
    return kit.json<ErrorResponse>({ error: problem }, 400)
  }

  const [row] = await ctx.db
    .insert(portalSounds)
    .values({
      id: body.id,
      portalId: ctx.portal.id,
      name: body.name,
      emoji: body.emoji,
      volume: body.volume,
      durationMs: body.durationMs,
      pathname: body.pathname,
      contentType: blob.contentType,
      bytes: blob.size,
      createdBy: ctx.user.id,
    })
    .onConflictDoNothing()
    .returning()
  if (!row) return kit.json<ErrorResponse>({ error: 'Este som já foi registrado.' }, 409)
  return kit.json<PortalSound>(toSound(row), 201)
}
