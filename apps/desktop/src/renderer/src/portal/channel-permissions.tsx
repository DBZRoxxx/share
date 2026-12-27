import {
  canGrant,
  has,
  P,
  PERMISSION_INFO,
  sortClasses,
  type ChannelPermKind,
  type OverridesResponse,
} from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { Check, Loader2, Lock, Plus, Slash, X } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Switch,
  Tooltip,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { ClassIcon } from './class-ui'
import { isAdministrator, usePortalPerms } from './permissions'

/** By Class id or user id. */
type Draft = Record<string, { allow: number; deny: number }>

const toDraft = ({ overrides, members = [] }: OverridesResponse): Draft =>
  Object.fromEntries([
    ...overrides.map((o) => [o.classId, { allow: o.allow, deny: o.deny }] as const),
    ...members.map((o) => [o.userId, { allow: o.allow, deny: o.deny }] as const),
  ])

const same = (a: { allow: number; deny: number } | undefined, b: typeof a) =>
  (a?.allow ?? 0) === (b?.allow ?? 0) && (a?.deny ?? 0) === (b?.deny ?? 0)

/**
 * A channel's overrides, like Discord: per Class (and @todos) or member, each
 * channel permission is allowed, denied or left to what they have already.
 */
export function ChannelPermissions({
  portal,
  channel,
  onDone,
}: {
  portal: PortalSummary
  channel: PortalChannel
  onDone: () => void
}) {
  const perms = usePortalPerms(portal)
  const [saved, setSaved] = useState<Draft | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [shown, setShown] = useState<string[]>([])
  /** Members with their own permissions here; null when the server has no such thing yet. */
  const [people, setPeople] = useState<string[] | null>(null)
  const me = useAuth((s) => s.profile?.id)
  const members = usePortals((s) => s.members[portal.id])
  const [selected, setSelected] = useState(portal.id)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    portalApi
      .overrides(channel.id)
      .then((res) => {
        if (!live) return
        const d = toDraft(res)
        setSaved(d)
        setDraft(d)
        setShown(res.overrides.map((o) => o.classId))
        setPeople(res.members?.map((o) => o.userId) ?? null)
      })
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : 'Não deu para abrir as permissões.')
        onDone()
      })
    return () => {
      live = false
    }
  }, [channel.id, onDone])

  const classes = useMemo(() => sortClasses(portal.classes), [portal.classes])
  const everyone = classes.find((c) => c.isDefault)!
  const rows = classes.filter((c) => c.isDefault || shown.includes(c.id))
  const addable = classes.filter((c) => !c.isDefault && !shown.includes(c.id))
  const kind: ChannelPermKind = channel.kind
  const infos = PERMISSION_INFO.filter((i) => i.kinds?.includes(kind))
  const byId = new Map(members?.map((m) => [m.userId, m]))
  const addablePeople = (members ?? []).filter(
    (m) =>
      !m.pending &&
      !people?.includes(m.userId) &&
      !isAdministrator(m, portal.classes) &&
      perms.canOverrideMember(m),
  )
  const person = people?.includes(selected) ? selected : null
  const cls = classes.find((c) => c.id === selected) ?? everyone
  const currentId = person ?? cls.id
  const target = person ? byId.get(person) : undefined
  const editable = person
    ? !!target && perms.canOverrideMember(target)
    : cls.isDefault || perms.canManageClass(cls)
  const myBits = channel.permissions
  const changed = Object.keys({ ...draft, ...saved }).filter((id) => !same(draft[id], saved?.[id]))
  const isPrivate = has(draft[portal.id]?.deny ?? 0, P.VIEW_CHANNELS)

  const setBit = (id: string, bit: number, state: 'allow' | 'neutral' | 'deny') =>
    setDraft((d) => {
      const o = d[id] ?? { allow: 0, deny: 0 }
      return {
        ...d,
        [id]: {
          allow: state === 'allow' ? o.allow | bit : o.allow & ~bit,
          deny: state === 'deny' ? o.deny | bit : o.deny & ~bit,
        },
      }
    })

  const save = async () => {
    setBusy(true)
    try {
      // Hiding the channel from @todos goes last, and showing it first: in between,
      // whoever is saving must keep seeing it.
      const rest = changed.filter((id) => id !== portal.id)
      const first = changed.filter((id) => id === portal.id)
      for (const id of isPrivate ? [...rest, ...first] : [...first, ...rest]) {
        const bits = draft[id] ?? { allow: 0, deny: 0 }
        if (people?.includes(id)) await portalApi.setMemberOverride(channel.id, id, bits)
        else await portalApi.setOverride(channel.id, id, bits)
      }
      await usePortals.getState().refreshPortal(portal.id)
      setSaved(draft)
      toast.success('Permissões salvas.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  if (!saved) {
    return (
      <div className="text-muted flex items-center justify-center gap-2 p-10 text-sm">
        <Loader2 className="size-4 animate-spin" /> Carregando…
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 px-6 pb-6">
      <div className="border-border bg-surface-2/50 flex items-center gap-3 rounded-xl border p-3">
        <Lock className="text-muted size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            {kind === 'table' ? 'Mesa privada' : 'Canal privado'}
          </p>
          <p className="text-muted text-xs">
            Só as classes e os membros que você permitir abaixo vão ver{' '}
            {kind === 'table' ? 'a mesa' : 'o canal'}.
          </p>
        </div>
        <Switch
          checked={isPrivate}
          disabled={!has(myBits, P.VIEW_CHANNELS)}
          aria-label="Canal privado"
          onCheckedChange={(on) => {
            setBit(portal.id, P.VIEW_CHANNELS, on ? 'deny' : 'neutral')
            if (!on) return
            setSelected(portal.id)
            // Whoever hides it stays in, unless they see every channel anyway.
            if (me && people && !perms.has(P.ADMINISTRATOR)) {
              if (!people.includes(me)) setPeople([...people, me])
              setBit(me, P.VIEW_CHANNELS, 'allow')
            }
          }}
        />
      </div>

      <div className="border-border flex h-[400px] min-h-0 overflow-hidden rounded-xl border">
        <div className="border-border bg-bg/30 flex w-48 shrink-0 flex-col gap-3 overflow-y-auto border-r p-2">
          <Group
            label="Classes"
            addLabel="Adicionar classe"
            empty={!addable.length}
            items={addable.map((c) => (
              <MenuItem
                key={c.id}
                onSelect={() => {
                  setShown((s) => [...s, c.id])
                  setSelected(c.id)
                }}
              >
                <ClassIcon cls={c} /> <span className="truncate">{c.name}</span>
              </MenuItem>
            ))}
          >
            {rows.map((c) => (
              <Row
                key={c.id}
                active={c.id === currentId}
                unsaved={!same(draft[c.id], saved[c.id])}
                icon={<ClassIcon cls={c} />}
                name={c.name}
                onClick={() => setSelected(c.id)}
              />
            ))}
          </Group>
          {people && (
            <Group
              label="Membros"
              addLabel="Adicionar membro"
              empty={!addablePeople.length}
              items={addablePeople.map((m) => (
                <MenuItem
                  key={m.userId}
                  onSelect={() => {
                    setPeople([...people, m.userId])
                    setSelected(m.userId)
                  }}
                >
                  <NameAvatar seed={m.userId} name={m.nickname} size="xs" src={m.avatarUrl} />
                  <span className="truncate">{m.nickname}</span>
                </MenuItem>
              ))}
            >
              {people.map((id) => {
                const m = byId.get(id)
                const name = m?.nickname ?? 'Membro'
                return (
                  <Row
                    key={id}
                    active={id === currentId}
                    unsaved={!same(draft[id], saved[id])}
                    icon={<NameAvatar seed={id} name={name} size="xs" src={m?.avatarUrl} />}
                    name={name}
                    onClick={() => setSelected(id)}
                  />
                )
              })}
              {!people.length && (
                <p className="text-muted px-2 text-xs">Ninguém com permissões próprias.</p>
              )}
            </Group>
          )}
        </div>

        <div className="min-w-0 flex-1 overflow-y-auto p-4">
          {!editable && (
            <p className="text-muted mb-3 text-xs">
              Você só pode mudar {person ? 'membros' : 'classes'} abaixo da sua classe mais alta.
            </p>
          )}
          <ul className="flex flex-col divide-y divide-[var(--color-border)]">
            {infos.map((info) => {
              const o = draft[currentId] ?? { allow: 0, deny: 0 }
              const state = has(o.allow, info.bit)
                ? 'allow'
                : has(o.deny, info.bit)
                  ? 'deny'
                  : 'neutral'
              const before = saved[currentId] ?? { allow: 0, deny: 0 }
              // Nobody sets in a channel what they do not have there themselves.
              const allowed = (next: typeof state) => {
                const allow = next === 'allow' ? o.allow | info.bit : o.allow & ~info.bit
                const deny = next === 'deny' ? o.deny | info.bit : o.deny & ~info.bit
                return canGrant(myBits, before.allow, allow) && canGrant(myBits, before.deny, deny)
              }
              return (
                <li key={info.key} className="flex items-center gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{info.label}</p>
                    <p className="text-muted text-xs">{info.description}</p>
                  </div>
                  <TriState
                    label={info.label}
                    value={state}
                    disabled={!editable}
                    canPick={allowed}
                    onChange={(next) => setBit(currentId, info.bit, next)}
                  />
                </li>
              )
            })}
          </ul>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {changed.length > 0 && (
          <span className="text-muted text-xs">Há alterações não salvas.</span>
        )}
        <Button
          type="button"
          variant="ghost"
          className="ml-auto"
          disabled={busy || !changed.length}
          onClick={() => setDraft(saved)}
        >
          Redefinir
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={busy || !changed.length}
          onClick={() => void save()}
        >
          {busy && <Loader2 className="animate-spin" />} Salvar alterações
        </Button>
      </div>
    </div>
  )
}

/** A list at the left, with a menu to add to it. */
function Group({
  label,
  addLabel,
  empty,
  items,
  children,
}: {
  label: string
  addLabel: string
  /** Nothing left to add. */
  empty: boolean
  items: ReactNode
  children: ReactNode
}) {
  return (
    <div>
      <div className="flex items-center justify-between px-1.5 pb-1.5">
        <span className="text-muted text-[11px] font-semibold tracking-widest uppercase">
          {label}
        </span>
        <Menu>
          <Tooltip content={addLabel}>
            <MenuTrigger asChild>
              <button
                type="button"
                disabled={empty}
                aria-label={addLabel}
                className="text-muted hover:text-fg rounded p-0.5 disabled:opacity-40"
              >
                <Plus className="size-3.5" />
              </button>
            </MenuTrigger>
          </Tooltip>
          <MenuContent align="start" className="max-h-72 w-52 overflow-y-auto">
            {items}
          </MenuContent>
        </Menu>
      </div>
      <div className="flex flex-col gap-px">{children}</div>
    </div>
  )
}

function Row({
  active,
  unsaved,
  icon,
  name,
  onClick,
}: {
  active: boolean
  unsaved: boolean
  icon: ReactNode
  name: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {unsaved && <span className="bg-accent size-1.5 shrink-0 rounded-full" title="Não salvo" />}
    </button>
  )
}

type Tri = 'allow' | 'neutral' | 'deny'

const TRI: { value: Tri; label: string; icon: typeof Check; active: string }[] = [
  { value: 'deny', label: 'Negar', icon: X, active: 'bg-danger text-white' },
  { value: 'neutral', label: 'Herdar', icon: Slash, active: 'bg-surface-3 text-fg' },
  { value: 'allow', label: 'Permitir', icon: Check, active: 'bg-success text-bg' },
]

/** ✕ / ⁄ / ✓, like Discord's channel permissions. */
function TriState({
  label,
  value,
  disabled,
  canPick,
  onChange,
}: {
  label: string
  value: Tri
  disabled?: boolean
  canPick: (value: Tri) => boolean
  onChange: (value: Tri) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="border-border flex shrink-0 overflow-hidden rounded-lg border"
    >
      {TRI.map(({ value: v, label: l, icon: Icon, active }) => (
        <Tooltip key={v} content={l}>
          <button
            type="button"
            role="radio"
            aria-checked={value === v}
            aria-label={l}
            disabled={disabled || (value !== v && !canPick(v))}
            onClick={() => onChange(v)}
            className={cn(
              'flex size-8 items-center justify-center transition-colors disabled:opacity-40',
              value === v ? active : 'text-muted hover:bg-surface-2',
            )}
          >
            <Icon className="size-4" />
          </button>
        </Tooltip>
      ))}
    </div>
  )
}
