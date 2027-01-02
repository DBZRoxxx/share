import type { TableDetail } from '@share/shared/table'
import type { TokenData, VttItem } from '@share/shared/vtt'
import {
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Navigation2,
  Navigation2Off,
  RotateCw,
  Settings,
  Trash2,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useTableCharacters } from '@/stores/sheets'
import { FrameColor } from './frame-color'
import { Popover } from './map-menus'

const item =
  'hover:bg-surface-3 flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm [&_svg]:size-4 [&_svg]:shrink-0'

/** One action of a token's menu: it runs and the menu closes. */
function Action({
  icon,
  label,
  danger = false,
  onClick,
  onClose,
}: {
  icon: ReactNode
  label: string
  danger?: boolean
  onClick: () => void
  onClose: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      className={cn(item, danger && 'text-danger')}
      onClick={() => {
        onClick()
        onClose()
      }}
    >
      {icon}
      {label}
    </button>
  )
}

/**
 * The Mestre's right click on a token: a menu of actions. Everything to set
 * (name, size, who moves it, life, vision, light) is in its settings.
 */
export function TokenMenu({
  item: token,
  viewingAs,
  onViewAs,
  onConfigure,
  at,
  onChange,
  onDelete,
  onClose,
}: {
  item: Extract<VttItem, { kind: 'token' }>
  /** The Mestre is looking through this token's eyes. */
  viewingAs: boolean
  onViewAs: (on: boolean) => void
  /** Opens the token's settings (identity, vision, light). */
  onConfigure: () => void
  at: { x: number; y: number }
  onChange: (patch: Partial<TokenData>, hidden?: boolean) => void
  onDelete: () => void
  onClose: () => void
}) {
  const data = token.data
  return (
    <Popover at={at} width={230} onClose={onClose}>
      <p className="text-muted truncate px-2 pt-0.5 text-xs font-semibold">
        {data.name || 'Token sem nome'}
      </p>
      <div className="flex flex-col">
        <Action
          icon={<Settings />}
          label="Configurações…"
          onClick={onConfigure}
          onClose={onClose}
        />
        <Action
          icon={<Eye />}
          label={viewingAs ? 'Voltar a ver tudo' : 'Ver pelos olhos deste token'}
          onClick={() => onViewAs(!viewingAs)}
          onClose={onClose}
        />
        <Action
          icon={<RotateCw />}
          label="Girar 90°"
          onClick={() => onChange({ rotation: (data.rotation + 90) % 360 })}
          onClose={onClose}
        />
        <Action
          icon={token.hidden ? <Eye /> : <EyeOff />}
          label={token.hidden ? 'Mostrar aos jogadores' : 'Ocultar dos jogadores'}
          onClick={() => onChange({}, !token.hidden)}
          onClose={onClose}
        />
        <Action
          icon={data.locked ? <LockOpen /> : <Lock />}
          label={data.locked ? 'Destravar' : 'Travar no lugar'}
          onClick={() => onChange({ locked: !data.locked })}
          onClose={onClose}
        />
      </div>
      {data.frame !== false && (
        <div className="border-border border-t px-2 py-2">
          <FrameColor data={data} onChange={onChange} />
        </div>
      )}
      <div className="border-border flex flex-col border-t pt-1">
        <Action icon={<Trash2 />} label="Apagar" danger onClick={onDelete} onClose={onClose} />
      </div>
    </Popover>
  )
}

/** A player's right click on their own token: whether it turns toward their cursor, and its rim. */
export function PlayerTokenMenu({
  item: token,
  at,
  onChange,
  onClose,
}: {
  item: Extract<VttItem, { kind: 'token' }>
  at: { x: number; y: number }
  onChange: (patch: Partial<TokenData>) => void
  onClose: () => void
}) {
  const on = token.data.faceCursor
  return (
    <Popover at={at} width={230} onClose={onClose}>
      <p className="text-muted truncate px-2 pt-0.5 text-xs font-semibold">
        {token.data.name || 'Seu token'}
      </p>
      <Action
        icon={on ? <Navigation2Off /> : <Navigation2 />}
        label={on ? 'Parar de virar para o cursor' : 'Virar para o cursor'}
        onClick={() => onChange({ faceCursor: !on })}
        onClose={onClose}
      />
      {token.data.frame !== false && (
        <div className="border-border border-t px-2 py-2">
          <FrameColor data={token.data} onChange={onChange} />
        </div>
      )}
    </Popover>
  )
}

/** Who moves a token besides the Mestre: a character of the mesa (its player) or a person. */
export function OwnerSelect({
  data,
  table,
  onChange,
}: {
  data: TokenData
  table: TableDetail
  onChange: (patch: Partial<TokenData>) => void
}) {
  const characters = useTableCharacters(table.channelId)
  const players = table.members.filter((m) => m.tag !== 'espectador')
  const value = data.characterId
    ? `c:${data.characterId}`
    : data.owners[0]
      ? `u:${data.owners[0]}`
      : ''
  const set = (next: string) => {
    if (next.startsWith('c:')) {
      const character = characters.find((c) => c.id === next.slice(2))
      if (!character) return
      onChange({
        characterId: character.id,
        owners: [character.ownerId],
        name: data.name || character.name,
      })
    } else if (next.startsWith('u:')) {
      onChange({ characterId: null, owners: [next.slice(2)] })
    } else {
      onChange({ characterId: null, owners: [] })
    }
  }
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted">Quem move</span>
      <select
        value={value}
        onChange={(e) => set(e.target.value)}
        className="border-border bg-surface h-8 rounded-md border px-1.5 text-sm outline-none"
      >
        <option value="">Só o Mestre</option>
        {characters.length > 0 && (
          <optgroup label="Personagens">
            {characters.map((c) => (
              <option key={c.id} value={`c:${c.id}`}>
                {c.name} ({c.ownerName})
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Pessoas">
          {players.map((m) => (
            <option key={m.userId} value={`u:${m.userId}`}>
              {m.nickname}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  )
}

/** A monster's own life bar: current and maximum (empty maximum removes it). */
export function BarFields({
  bar,
  onChange,
}: {
  bar: TokenData['bar']
  onChange: (bar: TokenData['bar']) => void
}) {
  const [value, setValue] = useState(String(bar?.value ?? ''))
  const [max, setMax] = useState(String(bar?.max ?? ''))
  const commit = () => {
    const m = Math.round(Number(max))
    if (!max.trim() || !Number.isFinite(m) || m <= 0) {
      if (bar) onChange(null)
      return
    }
    const v = value.trim() === '' ? m : Math.round(Number(value))
    if (!Number.isFinite(v)) return
    if (bar?.value === v && bar.max === m) return
    onChange({ value: Math.max(-9999, Math.min(99_999, v)), max: Math.min(99_999, m) })
  }
  const field =
    'border-border bg-surface h-8 w-full min-w-0 rounded-md border px-2 text-sm outline-none focus:border-accent'
  return (
    <div className="flex items-center gap-1 text-xs">
      <span className="text-muted mr-1 w-14">Vida</span>
      <input
        aria-label="Vida atual"
        inputMode="numeric"
        value={value}
        placeholder="atual"
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={field}
      />
      <span className="text-muted">/</span>
      <input
        aria-label="Vida máxima"
        inputMode="numeric"
        value={max}
        placeholder="máx."
        onChange={(e) => setMax(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className={field}
      />
    </div>
  )
}
