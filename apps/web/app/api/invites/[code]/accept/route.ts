import type { ErrorResponse } from '@share/shared'
import { isInviteCode, type InviteAcceptResponse, type InviteState } from '@share/shared/portal'
import { sql } from 'drizzle-orm'
import { requireUser } from '@/lib/auth/require-user'
import { invitePreview } from '@/lib/portals/invite-preview'
import { approverIds } from '@/lib/portals/store'
import { publishPortal, publishUser } from '@/lib/realtime'
import { routeKit } from '@/lib/route-kit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const kit = routeKit('POST', { limit: 20 })
export const OPTIONS = kit.OPTIONS

type Params = { params: Promise<{ code: string }> }

const REFUSED: Partial<Record<InviteState, string>> = {
  expired: 'Esse convite expirou. Peça um novo.',
  exhausted: 'Esse convite já foi usado o máximo de vezes. Peça um novo.',
  banned: 'Você foi banido deste Portal.',
  revoked: 'Esse convite foi cancelado. Peça um novo.',
}

/**
 * Joins the Portal with an invite. In a Portal with approval the person waits
 * for someone with Aprovar entradas. Checking the invite, counting the use and adding the member
 * happen in one statement, so two people can't take an invite's last use.
 */
export async function POST(request: Request, { params }: Params) {
  const limited = kit.limit(request)
  if (limited) return limited
  const me = await requireUser(request, kit.CORS)
  if (me instanceof Response) return me
  const code = (await params).code
  const invalid = (error = 'Esse convite não existe. Confira o link.') =>
    kit.json<ErrorResponse>({ error, code: 'invite_invalid' }, 410)
  if (!isInviteCode(code)) return invalid()

  const result = await me.db.execute<{
    portal_id: string
    pending: boolean
    owner_id: string
    portal_name: string
  }>(sql`
    with inv as (
      update portal_invites set uses = uses + 1
      where code = ${code}
        and revoked_at is null
        and (expires_at is null or expires_at > now())
        and (max_uses is null or uses < max_uses)
        and not exists (
          select 1 from portal_members m
          where m.portal_id = portal_invites.portal_id and m.user_id = ${me.user.id}::uuid
        )
        and not exists (
          select 1 from portal_bans b
          where b.portal_id = portal_invites.portal_id and b.user_id = ${me.user.id}::uuid
        )
      returning portal_id
    ),
    p as (select id, join_mode, owner_id, name from portals where id = (select portal_id from inv))
    insert into portal_members (portal_id, user_id, pending)
    select p.id, ${me.user.id}::uuid, p.join_mode = 'approval' from p
    on conflict do nothing
    returning portal_id, pending, (select owner_id from p) as owner_id,
      (select name from p) as portal_name
  `)
  const joined = result.rows[0]
  if (joined) {
    const portalId = joined.portal_id
    if (joined.pending) {
      const approvers = await approverIds(me.db, portalId, joined.owner_id)
      const asked = {
        type: 'join-request' as const,
        portalId,
        portalName: joined.portal_name,
        user: { id: me.user.id, nickname: me.user.nickname, avatarUrl: me.user.avatarUrl },
      }
      // 'portals' refreshes their list; 'join-request' tells them someone is waiting.
      await Promise.all(
        approvers.flatMap((id) => [publishUser(id, { type: 'portals' }), publishUser(id, asked)]),
      )
    }
    await publishPortal(portalId, { type: 'members' })
    await publishUser(me.user.id, { type: 'portals' })
    return kit.json<InviteAcceptResponse>({ portalId, pending: joined.pending })
  }

  // Nothing changed: already in (fine), or the invite no longer works.
  const preview = await invitePreview(me.db, code, me.user.id)
  if (!preview) return invalid()
  if (preview.state === 'member' || preview.state === 'pending') {
    return kit.json<InviteAcceptResponse>({
      portalId: preview.portal.id,
      pending: preview.state === 'pending',
    })
  }
  return invalid(REFUSED[preview.state])
}
