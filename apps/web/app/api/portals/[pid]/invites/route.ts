import type { ErrorResponse } from '@share/shared'
import { inviteCreateSchema, type InvitesResponse, type PortalInvite } from '@share/shared/portal'
import { and, desc, eq, isNull, or, gt, sql } from 'drizzle-orm'
import { portalInvites, users } from '@/db/schema'
import { forbidden, readBody, requirePortal } from '@/lib/portals/access'
import { createInviteCode, inviteExpiry } from '@/lib/portals/invites'
import { canCreateInvite, canManageInvites, canView } from '@/lib/portals/permissions'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('GET, POST', { limit: 60 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ pid: string }> }

/** Invites still usable. Gerenciar convites sees all of them; others only the ones they made. */
export async function GET(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  const all = canManageInvites(ctx.membership)
  const rows = await ctx.db
    .select({ invite: portalInvites, nickname: users.nickname })
    .from(portalInvites)
    .leftJoin(users, eq(users.id, portalInvites.createdBy))
    .where(
      and(
        eq(portalInvites.portalId, ctx.portal.id),
        isNull(portalInvites.revokedAt),
        or(isNull(portalInvites.expiresAt), gt(portalInvites.expiresAt, sql`now()`)),
        or(isNull(portalInvites.maxUses), sql`${portalInvites.uses} < ${portalInvites.maxUses}`),
        all ? undefined : eq(portalInvites.createdBy, ctx.user.id),
      ),
    )
    .orderBy(desc(portalInvites.createdAt))
    .limit(100)
  return kit.json<InvitesResponse>({
    invites: rows.map((r) => toInvite(r.invite, r.nickname)),
  })
}

/** Creates an invite with an expiry and a use limit. */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const ctx = await requirePortal(request, (await params).pid, kit.CORS, canView)
  if (ctx instanceof Response) return ctx
  if (!canCreateInvite(ctx.membership)) {
    return forbidden(kit.CORS, 'Você não pode convidar pessoas para este Portal.')
  }
  const body = await readBody(request, inviteCreateSchema, kit.CORS)
  if (body instanceof Response) return body

  // Codes are random; a clash is unlikely but retried.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await ctx.db
      .insert(portalInvites)
      .values({
        code: createInviteCode(),
        portalId: ctx.portal.id,
        createdBy: ctx.user.id,
        maxUses: body.maxUses,
        expiresAt: inviteExpiry(body.expiresInMinutes),
      })
      .onConflictDoNothing()
      .returning()
    if (row) return kit.json<PortalInvite>(toInvite(row, ctx.user.nickname), 201)
  }
  return kit.json<ErrorResponse>({ error: 'Não deu para criar o convite. Tente de novo.' }, 503)
}

function toInvite(row: typeof portalInvites.$inferSelect, nickname: string | null): PortalInvite {
  return {
    code: row.code,
    createdBy: row.createdBy && nickname ? { id: row.createdBy, nickname } : null,
    maxUses: row.maxUses,
    uses: row.uses,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}
