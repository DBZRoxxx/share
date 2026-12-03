import {
  canGrant,
  classNameSchema,
  CLASS_NAME_MAX,
  EVERYONE_NAME,
  has,
  P,
  PERMISSION_GROUPS,
  PERMISSION_INFO,
  PORTAL_CLASSES_MAX,
  sortClasses,
  type PortalClass,
} from '@share/shared/permissions'
import type { PortalSummary } from '@share/shared/portal'
import {
  ArrowLeft,
  ChevronRight,
  Eye,
  GripVertical,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  UserRound,
  X,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Field,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { usePortals } from '@/stores/portals'
import { CLASS_COLORS, ClassIcon } from '../class-ui'
import { usePortalPerms } from '../permissions'
import { usePortalUi } from '../portal-ui'
import { memberAction, SearchBox } from './members-section'

const openClass = (classId: string | null) => usePortalUi.getState().set({ classId })

/** Classes: the list, or the editor of the open one. Needs Gerenciar classes. */
export function ClassesSection({ portal }: { portal: PortalSummary }) {
  const classId = usePortalUi((s) => s.classId)
  const open = portal.classes.find((c) => c.id === classId)
  return open ? (
    <ClassEditor key={open.id} portal={portal} cls={open} />
  ) : (
    <ClassList portal={portal} />
  )
}

/** Members (not waiting) who hold each Class. */
function useClassCounts(portalId: string) {
  const members = usePortals((s) => s.members[portalId])
  return useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of members ?? []) {
      if (m.pending) continue
      for (const id of m.classIds) counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }, [members])
}

async function createClass(portal: PortalSummary) {
  try {
    const cls = await portalApi.createClass(portal.id, { name: 'nova classe' })
    await usePortals.getState().refreshPortal(portal.id)
    openClass(cls.id)
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu para criar a classe.')
  }
}

async function deleteClass(portal: PortalSummary, cls: PortalClass) {
  if (!window.confirm(`Apagar a classe “${cls.name}”? Quem tem essa classe vai perdê-la.`)) return
  try {
    await portalApi.removeClass(portal.id, cls.id)
    openClass(null)
    await memberAction(portal.id, async () => undefined)
    toast.success('Classe apagada.')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : 'Não deu para apagar a classe.')
  }
}

/** Pixels the pointer must move before a drag starts, so a plain click still opens the Class. */
const DRAG_THRESHOLD = 4

function ClassList({ portal }: { portal: PortalSummary }) {
  const perms = usePortalPerms(portal)
  const counts = useClassCounts(portal.id)
  const [query, setQuery] = useState('')
  // The order shown while dragging and until the server answers.
  const [order, setOrder] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const swallowClick = useRef(false)
  const sorted = sortClasses(portal.classes)
  const everyone = sorted.find((c) => c.isDefault)!
  const serverOthers = sorted.filter((c) => !c.isDefault)
  const others = order
    ? [
        ...order.flatMap((id) => serverOthers.find((c) => c.id === id) ?? []),
        ...serverOthers.filter((c) => !order.includes(c.id)),
      ]
    : serverOthers
  // Classes at or above the actor's top Class sit at the top and never move.
  const fixed = others.filter((c) => !perms.canManageClass(c)).length
  const q = query.trim().toLocaleLowerCase()
  const shown = others.filter((c) => !q || c.name.toLocaleLowerCase().includes(q))
  const sortable = !q && others.length > 1

  const commit = (ids: string[]) => {
    if (ids.join() === serverOthers.map((c) => c.id).join()) return setOrder(null)
    setOrder(ids)
    void memberAction(portal.id, () => portalApi.orderClasses(portal.id, ids)).finally(() =>
      setOrder(null),
    )
  }

  const moveTo = (ids: string[], id: string, index: number) => {
    const rest = ids.filter((x) => x !== id)
    const at = Math.min(Math.max(index, fixed), rest.length)
    return [...rest.slice(0, at), id, ...rest.slice(at)]
  }

  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || !sortable || (e.target as Element).closest('[data-no-drag]')) return
    const startY = e.clientY
    const start = others.map((c) => c.id)
    let current = start
    let dragging = false

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < DRAG_THRESHOLD) return
        dragging = true
        setDragId(id)
        setOrder(start)
        document.body.style.cursor = 'grabbing'
        document.body.style.userSelect = 'none'
      }
      // Where it lands: past the middle of every other row above the pointer.
      const rows = listRef.current?.querySelectorAll<HTMLElement>('[data-class-row]') ?? []
      let index = 0
      for (const row of rows) {
        if (row.dataset.classRow === id) continue
        const r = row.getBoundingClientRect()
        if (ev.clientY > r.top + r.height / 2) index++
      }
      const next = moveTo(current, id, index)
      if (next.join() !== current.join()) {
        current = next
        setOrder(next)
      }
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (!dragging) return
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setDragId(null)
      swallowClick.current = true
      setTimeout(() => (swallowClick.current = false), 0)
      commit(current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const onGripKey = (e: React.KeyboardEvent, id: string) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const ids = others.map((c) => c.id)
    const i = ids.indexOf(id)
    commit(moveTo(ids, id, e.key === 'ArrowUp' ? i - 1 : i + 1))
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-muted -mt-4 text-sm">
        Use classes para agrupar os membros do Portal e dar permissões a eles.
      </p>

      <button
        type="button"
        onClick={() => openClass(everyone.id)}
        className="border-border bg-surface-2/60 hover:bg-surface-2 flex items-center gap-3 rounded-xl border p-4 text-left transition-colors"
      >
        <span className="bg-surface-3 flex size-9 items-center justify-center rounded-full">
          <ClassIcon cls={everyone} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Permissões padrão</span>
          <span className="text-muted block text-xs">
            {EVERYONE_NAME} · vale para todos os membros do Portal
          </span>
        </span>
        <ChevronRight className="text-muted size-5" />
      </button>

      <div className="flex items-center gap-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar classes" />
        <Button
          variant="primary"
          size="sm"
          disabled={others.length >= PORTAL_CLASSES_MAX}
          onClick={() => void createClass(portal)}
        >
          <Plus /> Criar classe
        </Button>
      </div>
      <p className="text-muted -mt-2 text-xs">
        Os membros usam a cor da classe mais alta que têm nesta lista. Arraste as classes para
        reordenar; você só mexe nas classes abaixo da sua classe mais alta.
      </p>

      <div>
        <div className="border-border text-muted flex items-center border-b px-2 pb-2 text-xs font-semibold">
          <span className="w-6" />
          <span className="flex-1">Classes — {others.length}</span>
          <span className="w-24 text-center">Membros</span>
          <span className="w-20" />
        </div>
        <div
          ref={listRef}
          onClickCapture={(e) => {
            if (!swallowClick.current) return
            e.stopPropagation()
            e.preventDefault()
          }}
        >
          {shown.map((c) => {
            const editable = perms.canManageClass(c)
            const movable = editable && sortable
            const dragged = dragId === c.id
            return (
              <div
                key={c.id}
                data-class-row={c.id}
                onPointerDown={movable ? (e) => onPointerDown(e, c.id) : undefined}
                className={cn(
                  'border-border group flex items-center border-b px-2 py-2',
                  movable && 'touch-none',
                  dragged
                    ? 'bg-surface-2 ring-accent/60 relative z-10 rounded-lg shadow-lg ring-1 shadow-black/40'
                    : !dragId && 'hover:bg-surface-2/50',
                )}
              >
                <span className="flex w-6 shrink-0 items-center">
                  {movable && (
                    <button
                      type="button"
                      aria-label={`Mover ${c.name} (setas para cima e para baixo)`}
                      title="Arraste para reordenar"
                      onKeyDown={(e) => onGripKey(e, c.id)}
                      className={cn(
                        'text-muted hover:text-fg -ml-1 rounded p-0.5',
                        dragged ? 'cursor-grabbing' : 'cursor-grab',
                      )}
                    >
                      <GripVertical className="size-4" />
                    </button>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => openClass(c.id)}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2.5 text-left',
                    movable && (dragged ? 'cursor-grabbing' : 'cursor-pointer'),
                  )}
                >
                  <ClassIcon cls={c} className="size-5" />
                  <span className="truncate text-sm font-medium">{c.name}</span>
                  {!editable && (
                    <Lock className="text-muted size-3.5 shrink-0" aria-label="Acima da sua" />
                  )}
                </button>
                <span className="text-muted flex w-24 items-center justify-center gap-1 text-sm">
                  {counts.get(c.id) ?? 0} <UserRound className="size-3.5" />
                </span>
                <span data-no-drag className="flex w-20 items-center justify-end gap-1">
                  <IconButton label={editable ? 'Editar' : 'Ver'} onClick={() => openClass(c.id)}>
                    {editable ? <Pencil /> : <Eye />}
                  </IconButton>
                  {editable && (
                    <Menu>
                      <MenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Mais"
                          className="bg-surface-2 hover:bg-surface-3 flex size-8 items-center justify-center rounded-lg"
                        >
                          <MoreHorizontal className="size-4" />
                        </button>
                      </MenuTrigger>
                      <MenuContent align="end">
                        <MenuItem
                          className="text-danger"
                          onSelect={() => void deleteClass(portal, c)}
                        >
                          <Trash2 /> Apagar classe
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  )}
                </span>
              </div>
            )
          })}
        </div>
        {!others.length && (
          <p className="text-muted px-2 py-6 text-center text-sm">
            Nenhuma classe ainda. Crie uma para dar permissões a um grupo de membros, como Mestres
            ou Jogadores.
          </p>
        )}
      </div>
    </div>
  )
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className="bg-surface-2 hover:bg-surface-3 flex size-8 items-center justify-center rounded-lg disabled:opacity-30 [&_svg]:size-4"
      >
        {children}
      </button>
    </Tooltip>
  )
}

interface Draft {
  name: string
  color: string | null
  hoist: boolean
  permissions: number
}

const draftOf = (c: PortalClass): Draft => ({
  name: c.name,
  color: c.color,
  hoist: c.hoist,
  permissions: c.permissions,
})

/** Editing one Class, like Discord: the list at the left, its tabs at the right. */
function ClassEditor({ portal, cls }: { portal: PortalSummary; cls: PortalClass }) {
  const perms = usePortalPerms(portal)
  const editable = perms.canManageClass(cls)
  const members = usePortals((s) => s.members[portal.id])
  const [draft, setDraft] = useState<Draft>(() => draftOf(cls))
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(cls.isDefault ? 'permissions' : 'display')
  const saved = draftOf(cls)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const nameCheck = classNameSchema.safeParse(draft.name)
  const sorted = sortClasses(portal.classes)
  const holders = (members ?? []).filter((m) => !m.pending && m.classIds.includes(cls.id))

  const save = async () => {
    if (!cls.isDefault && !nameCheck.success) return
    setBusy(true)
    try {
      await portalApi.updateClass(
        portal.id,
        cls.id,
        cls.isDefault
          ? { permissions: draft.permissions }
          : { ...draft, name: nameCheck.success ? nameCheck.data : draft.name },
      )
      await usePortals.getState().refreshPortal(portal.id)
      toast.success('Classe salva.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  const leave = (next: string | null) => {
    if (dirty && !window.confirm('Sair sem salvar as alterações?')) return
    openClass(next)
  }

  return (
    <div className="-mt-2 flex min-h-[560px] gap-6">
      <div className="border-border flex w-48 shrink-0 flex-col border-r pr-3">
        <div className="flex items-center justify-between pb-3">
          <button
            type="button"
            onClick={() => leave(null)}
            className="text-muted hover:text-fg flex items-center gap-1.5 text-sm font-medium"
          >
            <ArrowLeft className="size-4" /> Voltar
          </button>
          {perms.has(P.MANAGE_CLASSES) && (
            <Tooltip content="Criar classe">
              <button
                type="button"
                aria-label="Criar classe"
                onClick={() => !dirty && void createClass(portal)}
                className="text-muted hover:text-fg rounded p-0.5"
              >
                <Plus className="size-4" />
              </button>
            </Tooltip>
          )}
        </div>
        <div className="flex flex-col gap-px overflow-y-auto">
          {sorted.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => c.id !== cls.id && leave(c.id)}
              className={cn(
                'flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm',
                c.id === cls.id
                  ? 'bg-surface-3 text-fg'
                  : 'text-muted hover:bg-surface-2 hover:text-fg',
              )}
            >
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ background: c.color ?? 'var(--color-muted)' }}
              />
              {!perms.canManageClass(c) && <Lock className="size-3 shrink-0" />}
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 pb-4">
          <h3 className="min-w-0 flex-1 truncate text-base font-semibold">
            {cls.isDefault ? 'Permissões padrão — @todos' : `Editar classe — ${cls.name}`}
          </h3>
          {editable && !cls.isDefault && (
            <Menu>
              <MenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mais"
                  className="text-muted hover:text-fg rounded-lg p-1"
                >
                  <MoreHorizontal className="size-5" />
                </button>
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem className="text-danger" onSelect={() => void deleteClass(portal, cls)}>
                  <Trash2 /> Apagar classe
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </div>
        {!editable && (
          <p className="border-border bg-surface-2/60 text-muted mb-4 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs">
            <Lock className="size-3.5 shrink-0" /> Esta classe está acima da sua classe mais alta:
            você só pode ver.
          </p>
        )}
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
          {!cls.isDefault && (
            <TabsList className="mb-5 self-start">
              <TabsTrigger value="display">Exibição</TabsTrigger>
              <TabsTrigger value="permissions">Permissões</TabsTrigger>
              <TabsTrigger value="members">Gerenciar membros ({holders.length})</TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="display" className="outline-none">
            <DisplayTab draft={draft} setDraft={setDraft} disabled={!editable} />
          </TabsContent>
          <TabsContent value="permissions" className="outline-none">
            <PermissionsTab
              draft={draft}
              setDraft={setDraft}
              before={cls.permissions}
              actorBits={perms.permissions}
              disabled={!editable}
              isDefault={cls.isDefault}
            />
          </TabsContent>
          <TabsContent value="members" className="outline-none">
            <ClassMembersTab portal={portal} cls={cls} disabled={!editable} />
          </TabsContent>
        </Tabs>
        {dirty && (
          <div className="border-border bg-bg sticky bottom-0 mt-6 flex items-center gap-3 rounded-xl border px-4 py-3 shadow-xl shadow-black/40">
            <span className="min-w-0 flex-1 text-sm">Cuidado — há alterações não salvas!</span>
            <Button variant="ghost" size="sm" onClick={() => setDraft(saved)} disabled={busy}>
              Redefinir
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void save()}
              disabled={busy || (!cls.isDefault && !nameCheck.success)}
            >
              {busy && <Loader2 className="animate-spin" />} Salvar alterações
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

function DisplayTab({
  draft,
  setDraft,
  disabled,
}: {
  draft: Draft
  setDraft: (fn: (d: Draft) => Draft) => void
  disabled: boolean
}) {
  const check = classNameSchema.safeParse(draft.name)
  const error = !check.success ? check.error.issues[0]?.message : null
  return (
    <div className="flex flex-col gap-6">
      <Field
        label="Nome da classe"
        hint={
          <span className={cn(error && 'text-danger')}>
            {error ?? `${Array.from(draft.name).length}/${CLASS_NAME_MAX}`}
          </span>
        }
      >
        <Input
          value={draft.name}
          disabled={disabled}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">Cor da classe</span>
        <p className="text-muted -mt-1 text-xs">
          Os membros usam a cor da classe mais alta que têm.
        </p>
        <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Cor">
          <button
            type="button"
            role="radio"
            aria-checked={draft.color === null}
            aria-label="Sem cor"
            title="Sem cor"
            disabled={disabled}
            onClick={() => setDraft((d) => ({ ...d, color: null }))}
            className={cn(
              'border-border bg-surface-2 flex size-8 items-center justify-center rounded-lg border',
              draft.color === null && 'ring-accent ring-2',
            )}
          >
            <X className="text-muted size-4" />
          </button>
          {CLASS_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={draft.color === color}
              aria-label={`Cor ${color}`}
              disabled={disabled}
              onClick={() => setDraft((d) => ({ ...d, color }))}
              className={cn(
                'size-8 rounded-lg ring-offset-2 ring-offset-[var(--color-surface)] transition',
                draft.color === color ? 'ring-accent ring-2' : 'hover:scale-110',
              )}
              style={{ background: color }}
            />
          ))}
          <label
            title="Outra cor"
            className={cn(
              'border-border relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-lg border',
              draft.color && !CLASS_COLORS.includes(draft.color) && 'ring-accent ring-2',
            )}
            style={{
              background:
                draft.color && !CLASS_COLORS.includes(draft.color)
                  ? draft.color
                  : 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
            }}
          >
            <input
              type="color"
              disabled={disabled}
              value={draft.color ?? '#e0a43a'}
              onChange={(e) => setDraft((d) => ({ ...d, color: e.target.value.toLowerCase() }))}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="Outra cor"
            />
          </label>
        </div>
        <p className="mt-2 text-sm">
          Prévia:{' '}
          <span className="font-semibold" style={{ color: draft.color ?? undefined }}>
            {draft.name || 'nova classe'}
          </span>
        </p>
      </div>

      <div className="border-border flex items-center justify-between gap-4 border-t pt-5">
        <div>
          <p className="text-sm font-medium">Mostrar membros separadamente</p>
          <p className="text-muted text-xs">
            Quem tem esta classe aparece num grupo próprio na lista de membros.
          </p>
        </div>
        <Switch
          checked={draft.hoist}
          disabled={disabled}
          aria-label="Mostrar membros separadamente"
          onCheckedChange={(hoist) => setDraft((d) => ({ ...d, hoist }))}
        />
      </div>
    </div>
  )
}

function PermissionsTab({
  draft,
  setDraft,
  before,
  actorBits,
  disabled,
  isDefault,
}: {
  draft: Draft
  setDraft: (fn: (d: Draft) => Draft) => void
  before: number
  actorBits: number
  disabled: boolean
  isDefault: boolean
}) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLocaleLowerCase()
  const infos = PERMISSION_INFO.filter(
    (i) =>
      !q ||
      i.label.toLocaleLowerCase().includes(q) ||
      i.description.toLocaleLowerCase().includes(q),
  )
  // Nobody hands out (or takes away) what they do not have.
  const may = (bit: number) => has(actorBits, bit)
  const clearable = canGrant(actorBits, before, 0)
  return (
    <div className="flex flex-col gap-2">
      <SearchBox value={query} onChange={setQuery} placeholder="Buscar permissões" />
      {isDefault && (
        <p className="text-muted mt-2 text-xs">
          Estas permissões valem para todo mundo no Portal. Para dar mais a alguns membros, crie uma
          classe.
        </p>
      )}
      {PERMISSION_GROUPS.map((group, gi) => {
        const list = infos.filter((i) => i.group === group)
        if (!list.length) return null
        return (
          <section key={group} className="mt-4">
            <div className="flex items-center justify-between pb-1">
              <h4 className="text-base font-semibold">Permissões {group.toLowerCase()}</h4>
              {gi === 0 && !disabled && (
                <button
                  type="button"
                  disabled={!clearable}
                  onClick={() => setDraft((d) => ({ ...d, permissions: 0 }))}
                  className="text-accent text-xs font-semibold hover:underline disabled:opacity-40"
                >
                  Limpar permissões
                </button>
              )}
            </div>
            <ul className="divide-border flex flex-col divide-y">
              {list.map((info) => (
                <li key={info.key} className="flex items-start justify-between gap-6 py-4">
                  <div>
                    <p className="text-sm font-medium">{info.label}</p>
                    <p className="text-muted text-xs">{info.description}</p>
                    {info.key === 'ADMINISTRATOR' && has(draft.permissions, info.bit) && (
                      <p className="text-warning mt-1.5 flex items-center gap-1 text-xs">
                        <TriangleAlert className="size-3.5" /> Quem tem esta classe pode fazer tudo,
                        até mudar as classes abaixo dela.
                      </p>
                    )}
                  </div>
                  <Switch
                    checked={has(draft.permissions, info.bit)}
                    disabled={disabled || !may(info.bit)}
                    aria-label={info.label}
                    onCheckedChange={(on) =>
                      setDraft((d) => ({
                        ...d,
                        permissions: on ? d.permissions | info.bit : d.permissions & ~info.bit,
                      }))
                    }
                  />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function ClassMembersTab({
  portal,
  cls,
  disabled,
}: {
  portal: PortalSummary
  cls: PortalClass
  disabled: boolean
}) {
  const members = usePortals((s) => s.members[portal.id])
  const [query, setQuery] = useState('')
  const [picking, setPicking] = useState(false)
  if (!members) return <p className="text-muted text-sm">Carregando…</p>
  const active = members.filter((m) => !m.pending)
  const q = query.trim().toLocaleLowerCase()
  const holders = active
    .filter((m) => m.classIds.includes(cls.id))
    .filter((m) => !q || m.nickname.toLocaleLowerCase().includes(q))
  const others = active.filter((m) => !m.classIds.includes(cls.id))
  const edit = (userId: string, on: boolean) =>
    void memberAction(portal.id, () =>
      portalApi.editMemberClasses(portal.id, userId, on ? { add: [cls.id] } : { remove: [cls.id] }),
    )
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Buscar membros" />
        {!disabled && (
          <Popover open={picking} onOpenChange={setPicking}>
            <PopoverTrigger asChild>
              <Button variant="primary" size="sm" disabled={!others.length}>
                <Plus /> Adicionar membros
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-80 w-64 overflow-y-auto p-1.5">
              {others.map((m) => (
                <button
                  key={m.userId}
                  type="button"
                  onClick={() => edit(m.userId, true)}
                  className="hover:bg-surface-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm"
                >
                  <NameAvatar seed={m.userId} name={m.nickname} size="sm" src={m.avatarUrl} />
                  <span className="truncate">{m.nickname}</span>
                </button>
              ))}
            </PopoverContent>
          </Popover>
        )}
      </div>
      {holders.map((m) => (
        <div
          key={m.userId}
          className="border-border flex items-center gap-3 rounded-xl border px-3 py-2"
        >
          <NameAvatar seed={m.userId} name={m.nickname} size="sm" src={m.avatarUrl} />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.nickname}</span>
          {!disabled && (
            <Tooltip content="Tirar a classe">
              <button
                type="button"
                aria-label={`Tirar ${cls.name} de ${m.nickname}`}
                onClick={() => edit(m.userId, false)}
                className="text-muted hover:text-danger rounded-full p-1"
              >
                <X className="size-4" />
              </button>
            </Tooltip>
          )}
        </div>
      ))}
      {!holders.length && (
        <p className="text-muted py-6 text-center text-sm">
          {q ? 'Ninguém com esse nome.' : 'Ninguém tem esta classe ainda.'}
        </p>
      )}
    </div>
  )
}
