import { P, sortClasses, type PortalClass } from '@share/shared/permissions'
import type { PortalMember, PortalSummary } from '@share/shared/portal'
import { Ban, Check, Crown, Plus, Search, UserX, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { confirmAction } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { ClassChip, ClassIcon } from '../class-ui'
import { banMember } from '../moderation'
import { usePortalPerms } from '../permissions'

/** Runs a change, then reloads the members and the Portal (permissions may have changed). */
export async function memberAction(portalId: string, fn: () => Promise<unknown>) {
  try {
    await fn()
    await Promise.all([
      usePortals.getState().loadMembers(portalId),
      usePortals.getState().refreshPortal(portalId),
    ])
    return true
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu certo.')
    return false
  }
}

/** Membros: their Classes, removing them, and people waiting to join. */
export function MembersSection({ portal }: { portal: PortalSummary }) {
  const members = usePortals((s) => s.members[portal.id])
  const me = useAuth((s) => s.profile?.id)
  const perms = usePortalPerms(portal)
  const [query, setQuery] = useState('')
  if (!members) return <p className="text-muted text-sm">Carregando…</p>
  const pending = perms.has(P.APPROVE_MEMBERS) ? members.filter((m) => m.pending) : []
  const q = query.trim().toLocaleLowerCase()
  const active = members
    .filter((m) => !m.pending)
    .filter((m) => !q || m.nickname.toLocaleLowerCase().includes(q))
  const kick = async (m: PortalMember) => {
    const ok = await confirmAction({
      title: `Expulsar ${m.nickname} do Portal?`,
      description: 'A pessoa sai do Portal, mas pode voltar com um convite.',
      action: 'Expulsar',
    })
    if (ok) act(() => portalApi.removeMember(portal.id, m.userId))
  }
  const act = (fn: () => Promise<unknown>) => void memberAction(portal.id, fn)

  return (
    <div className="flex flex-col gap-6">
      {pending.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-muted text-xs font-semibold tracking-widest uppercase">
            Pedidos para entrar — {pending.length}
          </h3>
          {pending.map((m) => (
            <MemberRow key={m.userId} member={m} portal={portal}>
              <Button
                size="sm"
                variant="primary"
                onClick={() => act(() => portalApi.approve(portal.id, m.userId))}
              >
                <Check /> Aceitar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => act(() => portalApi.removeMember(portal.id, m.userId))}
              >
                <X /> Recusar
              </Button>
            </MemberRow>
          ))}
        </section>
      )}
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <h3 className="text-muted text-xs font-semibold tracking-widest uppercase">
            Membros — {members.filter((m) => !m.pending).length}
          </h3>
          <SearchBox value={query} onChange={setQuery} placeholder="Buscar membros" />
        </div>
        {active.map((m) => (
          <MemberRow key={m.userId} member={m} portal={portal} showClasses>
            {m.owner ? (
              <span className="text-accent flex items-center gap-1 text-xs">
                <Crown className="size-3.5" /> Dono
              </span>
            ) : m.userId === me ? (
              <span className="text-muted text-xs">Você</span>
            ) : (
              <>
                {perms.canKick(m) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger"
                    onClick={() => void kick(m)}
                  >
                    <UserX /> Expulsar
                  </Button>
                )}
                {perms.canBan(m) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-danger"
                    onClick={() => void banMember(portal.id, m.userId, m.nickname)}
                  >
                    <Ban /> Banir
                  </Button>
                )}
              </>
            )}
          </MemberRow>
        ))}
        {!active.length && <p className="text-muted text-sm">Ninguém com esse nome.</p>}
      </section>
    </div>
  )
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
}) {
  return (
    <label className="border-border bg-surface-2 focus-within:border-accent ml-auto flex h-9 w-56 items-center gap-2 rounded-xl border px-3 text-sm transition-colors">
      <Search className="text-muted size-4 shrink-0" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="placeholder:text-muted min-w-0 flex-1 bg-transparent outline-none"
      />
    </label>
  )
}

function MemberRow({
  member,
  portal,
  showClasses,
  children,
}: {
  member: PortalMember
  portal: PortalSummary
  showClasses?: boolean
  children: React.ReactNode
}) {
  const perms = usePortalPerms(portal)
  const classes = sortClasses(portal.classes).filter((c) => !c.isDefault)
  const held = classes.filter((c) => member.classIds.includes(c.id))
  const assignable = classes.filter((c) => perms.canManageClass(c))
  const edit = (add: string[], remove: string[]) =>
    void memberAction(portal.id, () =>
      portalApi.editMemberClasses(portal.id, member.userId, { add, remove }),
    )
  return (
    <div className="border-border flex items-center gap-3 rounded-xl border px-3 py-2">
      <NameAvatar seed={member.userId} name={member.nickname} size="sm" src={member.avatarUrl} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{member.nickname}</span>
        {showClasses && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {held.map((c) => (
              <ClassChip
                key={c.id}
                cls={c}
                onRemove={perms.canManageClass(c) ? () => edit([], [c.id]) : undefined}
              />
            ))}
            {assignable.length > 0 && (
              <ClassPicker
                classes={assignable}
                held={member.classIds}
                onToggle={(c, on) => (on ? edit([c.id], []) : edit([], [c.id]))}
              />
            )}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  )
}

/** The "+" next to a member's Classes: the ones the user may give or take. */
function ClassPicker({
  classes,
  held,
  onToggle,
}: {
  classes: PortalClass[]
  held: string[]
  onToggle: (cls: PortalClass, on: boolean) => void
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Dar classe"
          title="Dar classe"
          className="border-border text-muted hover:text-fg hover:bg-surface-2 flex size-5 items-center justify-center rounded-md border"
        >
          <Plus className="size-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-72 w-56 overflow-y-auto p-1.5">
        {classes.map((c) => {
          const on = held.includes(c.id)
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onToggle(c, !on)}
              className="hover:bg-surface-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm"
            >
              <ClassIcon cls={c} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {on && <Check className="text-accent size-4" />}
            </button>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}
