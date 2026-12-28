import { has, P, sortClasses } from '@share/shared/permissions'
import {
  PRIVATE_CHANNEL_MEMBERS_MAX,
  type PortalMember,
  type PortalSummary,
} from '@share/shared/portal'
import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Input } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { ClassIcon } from './class-ui'
import { isAdministrator, usePortalPerms } from './permissions'

export interface Access {
  classIds: string[]
  userIds: string[]
}

const toggled = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]

/**
 * Who gets into a new private channel: the Classes the user may choose, and every
 * member (locked, with the reason, when there is nothing to choose for them).
 */
export function ChannelAccess({
  portal,
  value,
  onChange,
}: {
  portal: PortalSummary
  value: Access
  onChange: (value: Access) => void
}) {
  const me = useAuth((s) => s.profile?.id)
  const members = usePortals((s) => s.members[portal.id])
  const perms = usePortalPerms(portal)
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const matches = (name: string) => !q || name.toLocaleLowerCase().includes(q)
  /** Why a member's access is not up to the user, and what it is; null when it is. */
  const lockOf = (m: PortalMember): { note: string; sees: boolean } | null => {
    if (m.userId === me) return { note: 'Você', sees: true }
    if (isAdministrator(m, portal.classes)) return { note: 'Administrador', sees: true }
    if (!perms.canOverrideMember(m)) return { note: 'Acima do seu alcance', sees: false }
    return null
  }
  // Administrator Classes see every channel: nothing to choose for them.
  const classes = sortClasses(portal.classes).filter(
    (c) =>
      !c.isDefault &&
      !has(c.permissions, P.ADMINISTRATOR) &&
      perms.canManageClass(c) &&
      matches(c.name),
  )
  const people = (members ?? [])
    .filter((m) => !m.pending && matches(m.nickname))
    .map((member) => ({ member, lock: lockOf(member) }))
    // Who can be chosen comes first.
    .sort((a, b) => Number(!!a.lock) - Number(!!b.lock))
  const full = value.userIds.length >= PRIVATE_CHANNEL_MEMBERS_MAX

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // Enter here searches; it does not create the channel.
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        placeholder="Buscar classes e membros"
        aria-label="Buscar classes e membros"
      />
      <div className="border-border flex h-36 flex-col gap-px overflow-y-auto rounded-xl border p-1.5">
        {classes.length > 0 && <Heading>Classes</Heading>}
        {classes.map((c) => (
          <Option
            key={c.id}
            checked={value.classIds.includes(c.id)}
            onToggle={() => onChange({ ...value, classIds: toggled(value.classIds, c.id) })}
          >
            <ClassIcon cls={c} /> <span className="min-w-0 flex-1 truncate">{c.name}</span>
          </Option>
        ))}
        {people.length > 0 && <Heading>Membros</Heading>}
        {people.map(({ member: m, lock }) => {
          const checked = lock ? lock.sees : value.userIds.includes(m.userId)
          return (
            <Option
              key={m.userId}
              checked={checked}
              disabled={!!lock || (full && !checked)}
              note={lock?.note}
              onToggle={() => onChange({ ...value, userIds: toggled(value.userIds, m.userId) })}
            >
              <NameAvatar seed={m.userId} name={m.nickname} size="xs" src={m.avatarUrl} />
              <span className="min-w-0 flex-1 truncate">{m.nickname}</span>
            </Option>
          )
        })}
        {!classes.length && !people.length && (
          <p className="text-muted m-auto text-xs">
            {!members ? 'Carregando…' : q ? 'Nada com esse nome.' : 'Ninguém para escolher.'}
          </p>
        )}
      </div>
      <p className="text-muted text-xs">Dá para mudar isso depois, nas permissões do canal.</p>
    </div>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted px-2 pt-1.5 pb-1 text-[11px] font-semibold tracking-widest uppercase">
      {children}
    </p>
  )
}

function Option({
  checked,
  disabled,
  note,
  onToggle,
  children,
}: {
  checked: boolean
  disabled?: boolean
  /** Short text by the box, such as why it is locked. */
  note?: string
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={onToggle}
      className="hover:bg-surface-2 flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm disabled:opacity-40"
    >
      {children}
      {note && <span className="text-muted shrink-0 text-xs">{note}</span>}
      <span
        className={cn(
          'border-border flex size-4 shrink-0 items-center justify-center rounded border',
          checked && 'border-accent bg-accent text-accent-fg',
        )}
      >
        {checked && <Check className="size-3" strokeWidth={3} />}
      </span>
    </button>
  )
}
