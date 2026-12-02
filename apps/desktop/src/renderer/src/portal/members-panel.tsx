import type { PortalMember, PortalSummary } from '@share/shared/portal'
import { Crown, Volume2 } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { StatusDot } from '@/components/account-ui'
import { openUserCard } from '@/components/user-card'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useAvatars } from '@/stores/avatars'
import { useCall } from '@/stores/call'
import { usePortals } from '@/stores/portals'

/** Members of the Portal, admins first, with who is in a voice channel. */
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
    const ids = new Set<string>()
    for (const c of portal.channels) for (const p of voice[c.id] ?? []) ids.add(p.identity)
    if (myId) {
      if (meInVoice) ids.add(myId)
      else ids.delete(myId)
    }
    return ids
  }, [portal.channels, voice, myId, meInVoice])

  const active = members?.filter((m) => !m.pending) ?? []
  const admins = active.filter((m) => m.role === 'admin')
  const others = active.filter((m) => m.role !== 'admin')

  return (
    <aside
      aria-label="Membros do Portal"
      className="border-border bg-surface flex w-60 shrink-0 flex-col overflow-y-auto border-l p-3"
    >
      {!members ? (
        <p className="text-muted px-2 text-xs">Carregando membros…</p>
      ) : (
        <>
          <Group
            label={`Admins — ${admins.length}`}
            members={admins}
            portal={portal}
            inVoice={inVoice}
          />
          <Group
            label={`Membros — ${others.length}`}
            members={others}
            portal={portal}
            inVoice={inVoice}
          />
        </>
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
  inVoice: Set<string>
}) {
  if (!members.length) return null
  return (
    <section className="mb-4">
      <h2 className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {label}
      </h2>
      <ul className="flex flex-col gap-px">
        {members.map((m) => (
          <li
            key={m.userId}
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
                <span className="truncate">{m.nickname}</span>
                {m.userId === portal.ownerId && (
                  <Crown className="text-accent size-3.5 shrink-0" aria-label="Dono" />
                )}
              </span>
            </span>
            {inVoice.has(m.userId) && (
              <Volume2 className="text-success size-3.5 shrink-0" aria-label="Na voz" />
            )}
          </li>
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
