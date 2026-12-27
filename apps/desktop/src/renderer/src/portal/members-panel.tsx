import { nameColor } from '@share/shared/permissions'
import type { PortalMember, PortalSummary } from '@share/shared/portal'
import { Crown, Volume2 } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { StatusDot } from '@/components/account-ui'
import { openUserCard } from '@/components/user-card'
import { UserHoverCard } from '@/components/user-hover-card'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useAvatars } from '@/stores/avatars'
import { useCall } from '@/stores/call'
import { usePortals } from '@/stores/portals'
import { MemberMenu } from './moderation'
import { groupMembers } from './permissions'

/**
 * Members of the Portal: one group per Class shown separately (top first), then
 * everyone else; names in their Class's color, with who is in a voice channel.
 */
export function MembersPanel({ portal }: { portal: PortalSummary }) {
  const members = usePortals((s) => s.members[portal.id])
  const voice = usePortals((s) => s.voice)
  const myId = useAuth((s) => s.profile?.id)
  // The user's own call is known here first: the server's list lags behind a join or a leave.
  const meInVoice = useCall(
    (s) =>
      s.target?.portalId === portal.id &&
      (s.status.state === 'connecting' || s.status.state === 'connected'),
  )

  useFillAvatars(members)

  const inVoice = useMemo(() => {
    const where = new Map<string, string>()
    for (const c of portal.channels) for (const p of voice[c.id] ?? []) where.set(p.identity, c.id)
    if (myId) {
      if (meInVoice) where.set(myId, '')
      else where.delete(myId)
    }
    return where
  }, [portal.channels, voice, myId, meInVoice])

  const groups = useMemo(
    () =>
      groupMembers(
        (members ?? []).filter((m) => !m.pending),
        portal.classes,
      ),
    [members, portal.classes],
  )

  return (
    <aside
      aria-label="Membros do Portal"
      className="border-border bg-surface flex w-60 shrink-0 flex-col overflow-y-auto border-l p-3"
    >
      {!members ? (
        <p className="text-muted px-2 text-xs">Carregando membros…</p>
      ) : (
        groups.map((g) => (
          <Group
            key={g.cls?.id ?? 'rest'}
            label={`${g.cls?.name ?? 'Membros'} — ${g.members.length}`}
            members={g.members}
            portal={portal}
            inVoice={inVoice}
          />
        ))
      )}
    </aside>
  )
}

function Group({
  label,
  members,
  portal,
  inVoice,
}: {
  label: string
  members: PortalMember[]
  portal: PortalSummary
  /** The voice channel each person is in. */
  inVoice: Map<string, string>
}) {
  if (!members.length) return null
  return (
    <section className="mb-4">
      <h2 className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {label}
      </h2>
      <ul className="flex flex-col gap-px">
        {members.map((m) => (
          <MemberMenu
            key={m.userId}
            member={m}
            place={{ portalId: portal.id, channelId: inVoice.get(m.userId) ?? null }}
          >
            <UserHoverCard userId={m.userId} side="left">
              <li
                className="hover:bg-surface-2 flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5"
                title={m.owner ? 'Criou este Portal' : undefined}
                onClick={() => openUserCard(m.userId)}
              >
                <span className="relative">
                  <NameAvatar seed={m.userId} name={m.nickname} size="sm" src={m.avatarUrl} />
                  <span className="absolute -right-0.5 -bottom-0.5">
                    <StatusDot status={m.status} />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 truncate text-sm font-medium">
                    <span
                      className="truncate"
                      style={{ color: nameColor(m.classIds, portal.classes) ?? undefined }}
                    >
                      {m.nickname}
                    </span>
                    {m.userId === portal.ownerId && (
                      <Crown className="text-accent size-3.5 shrink-0" aria-label="Dono" />
                    )}
                  </span>
                </span>
                {inVoice.has(m.userId) && (
                  <Volume2 className="text-success size-3.5 shrink-0" aria-label="Na voz" />
                )}
              </li>
            </UserHoverCard>
          </MemberMenu>
        ))}
      </ul>
    </section>
  )
}

/** Chat messages and voice tiles show members' photos even when they are not in a call. */
function useFillAvatars(members: PortalMember[] | undefined) {
  useEffect(() => {
    if (!members) return
    const { set } = useAvatars.getState()
    for (const m of members) set(m.userId, m.avatarUrl)
  }, [members])
}
