import {
  LIGHT_ANIMATIONS,
  WALL_SENSES,
  type LightData,
  type LightSettings,
  type WallData,
  type WallSense,
} from '@share/shared/vtt'
import { Lightbulb, LightbulbOff, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { WALL_KINDS, wallKindOf, type WallKind } from './tool-options'

/** A small menu by the pointer that closes on a click elsewhere or Esc. */
export function Popover({
  at,
  width,
  onClose,
  children,
}: {
  at: { x: number; y: number }
  width: number
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])
  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="border-border bg-surface-2 fixed z-50 flex max-h-[calc(100vh-20px)] flex-col gap-2 overflow-y-auto rounded-xl border p-2 text-sm shadow-2xl"
      style={{
        left: Math.min(at.x, window.innerWidth - width - 10),
        top: Math.max(10, Math.min(at.y, window.innerHeight - 560)),
        width,
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  )
}

const danger =
  'hover:bg-surface-3 text-danger flex items-center gap-2 rounded-md px-2 py-1.5 text-left'

const SENSE_LABEL: Record<WallSense, string> = {
  normal: 'Bloqueia',
  limited: 'Limitada (só a segunda)',
  none: 'Não bloqueia',
  proximity: 'Proximidade (vê de perto)',
  distance: 'Distância (só de longe)',
}

const select =
  'border-border bg-surface h-8 w-full min-w-0 rounded-md border px-1.5 text-sm outline-none'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  )
}

/**
 * The Mestre's right click on a wall or door, set like Foundry's: what it
 * stops (movement, sight, light), from which side, the door and its state.
 * With several walls selected, a change goes to all of them.
 */
export function WallMenu({
  wall,
  count,
  units,
  at,
  onChange,
  onDelete,
  onClose,
}: {
  wall: WallData
  /** How many walls the change goes to. */
  count: number
  units: string
  at: { x: number; y: number }
  onChange: (patch: Partial<WallData>) => void
  onDelete: () => void
  onClose: () => void
}) {
  const kind = wallKindOf(wall)
  const [threshold, setThreshold] = useState(String(wall.threshold))
  const proximity = (['proximity', 'distance'] as WallSense[]).some(
    (s) => wall.sight === s || wall.light === s,
  )
  const commitThreshold = () => {
    const t = Number(threshold.replace(',', '.'))
    if (Number.isFinite(t) && t >= 0 && t !== wall.threshold) {
      onChange({ threshold: Math.min(t, 10_000) })
    }
  }
  const sense = (key: 'sight' | 'light') => (
    <select
      value={wall[key]}
      onChange={(e) => onChange({ [key]: e.target.value as WallSense })}
      className={select}
    >
      {WALL_SENSES.map((s) => (
        <option key={s} value={s}>
          {SENSE_LABEL[s]}
        </option>
      ))}
    </select>
  )
  return (
    <Popover at={at} width={260} onClose={onClose}>
      {count > 1 && <p className="text-muted text-xs">{count} paredes selecionadas</p>}
      <Field label="Tipo">
        <select
          value={kind}
          onChange={(e) => {
            const { preset } = WALL_KINDS[e.target.value as WallKind]
            onChange({ ...preset, ...(preset.door === 'none' ? { state: 'closed' } : {}) })
          }}
          className={select}
        >
          {kind === 'custom' && <option value="custom">Personalizada</option>}
          {(Object.keys(WALL_KINDS) as WallKind[]).map((k) => (
            <option key={k} value={k}>
              {WALL_KINDS[k].label}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Movimento">
          <select
            value={wall.move}
            onChange={(e) => onChange({ move: e.target.value as WallData['move'] })}
            className={select}
          >
            <option value="normal">Bloqueia</option>
            <option value="none">Não bloqueia</option>
          </select>
        </Field>
        <Field label="Lados">
          <select
            value={wall.dir}
            onChange={(e) => onChange({ dir: e.target.value as WallData['dir'] })}
            className={select}
          >
            <option value="both">Os dois</option>
            <option value="left">Só num sentido (seta)</option>
            <option value="right">No sentido oposto</option>
          </select>
        </Field>
        <Field label="Visão">{sense('sight')}</Field>
        <Field label="Luz">{sense('light')}</Field>
      </div>
      {proximity && (
        <Field label={`Distância da proximidade (${units})`}>
          <input
            inputMode="decimal"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            onBlur={commitThreshold}
            onKeyDown={(e) => e.key === 'Enter' && commitThreshold()}
            className={cn(select, 'px-2')}
          />
        </Field>
      )}
      <Field label="Porta">
        <select
          value={wall.door}
          onChange={(e) => {
            const door = e.target.value as WallData['door']
            onChange({ door, ...(door === 'none' ? { state: 'closed' } : {}) })
          }}
          className={select}
        >
          <option value="none">Não é porta</option>
          <option value="door">Porta</option>
          <option value="secret">Porta secreta</option>
        </select>
      </Field>
      {wall.door !== 'none' && (
        <div className="flex gap-1 text-xs">
          {(
            [
              ['closed', 'Fechada'],
              ['open', 'Aberta'],
              ['locked', 'Trancada'],
            ] as const
          ).map(([state, label]) => (
            <button
              key={state}
              type="button"
              onClick={() => onChange({ state })}
              className={cn(
                'flex-1 rounded-md px-1.5 py-1',
                wall.state === state ? 'bg-accent text-accent-fg' : 'hover:bg-surface-3',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={danger}
        onClick={() => {
          onDelete()
          onClose()
        }}
      >
        <Trash2 className="size-4" /> {count > 1 ? `Apagar ${count} paredes` : 'Apagar'}
      </button>
    </Popover>
  )
}

const ANIMATION_LABEL: Record<LightData['animation'], string> = {
  none: 'Nenhuma',
  torch: 'Tocha',
  pulse: 'Pulsando',
  flicker: 'Lâmpada falhando',
}

/** A slider with its value shown next to its name. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  shown,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  shown?: string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className={cn('flex flex-col gap-1 text-xs', disabled && 'opacity-50')}>
      <span className="text-muted flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums">{shown ?? value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

/** A distance in scene units, saved on Enter or when leaving the field. */
export function NumberField({
  label,
  value,
  onCommit,
  className,
}: {
  label: string
  value: number
  onCommit: (value: number) => void
  className?: string
}) {
  const [text, setText] = useState(String(value))
  // Changed elsewhere (another field, someone else): show the new value.
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setText(String(value))
  }
  const commit = () => {
    const n = Number(text.replace(',', '.'))
    if (!Number.isFinite(n) || n < 0) {
      setText(String(value))
      return
    }
    if (n !== value) onCommit(Math.min(n, 10_000))
  }
  return (
    <label className={cn('flex flex-col gap-1 text-xs', className)}>
      <span className="text-muted">{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
        className="border-border bg-surface focus:border-accent h-8 w-full min-w-0 rounded-md border px-2 text-sm outline-none"
      />
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`
const deg = (v: number) => ((v % 360) + 360) % 360

/**
 * How a light shines, like Foundry's light settings: radii, luminosity (or a
 * darkness source), attenuation, color, beam, animation and walls. A light
 * on the map aims its beam; a token's points where the token faces.
 */
export function LightFields({
  light,
  units,
  token = false,
  onChange,
}: {
  light: LightSettings
  units: string
  /** A token's light: its beam follows where the token faces. */
  token?: boolean
  onChange: (patch: Partial<LightSettings>) => void
}) {
  const darkness = light.luminosity < 0
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label={`Penumbra (${units})`}
          value={light.dim}
          onCommit={(dim) => onChange({ dim: Math.max(dim, light.bright) })}
        />
        <NumberField
          label={`Luz plena (${units})`}
          value={light.bright}
          onCommit={(bright) => onChange({ bright, dim: Math.max(light.dim, bright) })}
        />
        <Slider
          label={darkness ? 'Força da escuridão' : 'Luminosidade'}
          value={Math.abs(light.luminosity)}
          min={0.05}
          max={1}
          step={0.05}
          shown={pct(Math.abs(light.luminosity))}
          onChange={(v) => onChange({ luminosity: darkness ? -v : v })}
        />
        <Slider
          label="Atenuação"
          value={light.attenuation}
          min={0}
          max={1}
          step={0.05}
          shown={pct(light.attenuation)}
          onChange={(attenuation) => onChange({ attenuation })}
        />
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">Cor</span>
          <input
            type="color"
            value={light.color}
            disabled={darkness}
            onChange={(e) => onChange({ color: e.target.value })}
            className="h-8 w-full cursor-pointer rounded-md bg-transparent disabled:opacity-40"
          />
        </label>
        <Slider
          label="Intensidade da cor"
          value={light.intensity}
          min={0}
          max={1}
          step={0.05}
          shown={pct(light.intensity)}
          disabled={darkness}
          onChange={(intensity) => onChange({ intensity })}
        />
        <Slider
          label="Ângulo de emissão"
          value={light.angle}
          min={10}
          max={360}
          step={5}
          shown={`${Math.round(light.angle)}°`}
          onChange={(angle) => onChange({ angle })}
        />
        {token ? (
          <p className="text-muted self-end text-xs">
            {light.angle < 360 ? 'Aponta para onde o token olha.' : 'Ilumina em volta do token.'}
          </p>
        ) : (
          <Slider
            label="Direção"
            value={deg(light.direction)}
            min={0}
            max={355}
            step={5}
            shown={`${Math.round(deg(light.direction))}°`}
            disabled={light.angle >= 360}
            onChange={(direction) => onChange({ direction })}
          />
        )}
      </div>
      <label className="flex items-start gap-2 text-xs">
        <input
          type="checkbox"
          checked={darkness}
          onChange={(e) =>
            onChange({ luminosity: (e.target.checked ? -1 : 1) * Math.abs(light.luminosity) })
          }
          className="accent-accent mt-0.5"
        />
        <span>
          Fonte de escuridão
          <span className="text-muted block">
            Escurece o que alcança em vez de iluminar (escuridão mágica).
          </span>
        </span>
      </label>
      <div className="border-border grid grid-cols-2 gap-2 border-t pt-2 text-xs">
        <label className="col-span-2 flex flex-col gap-1">
          <span className="text-muted">Animação</span>
          <select
            value={light.animation}
            onChange={(e) => onChange({ animation: e.target.value as LightData['animation'] })}
            className="border-border bg-surface h-8 rounded-md border px-1.5 text-sm outline-none"
          >
            {LIGHT_ANIMATIONS.map((a) => (
              <option key={a} value={a}>
                {ANIMATION_LABEL[a]}
              </option>
            ))}
          </select>
        </label>
        {light.animation !== 'none' && (
          <>
            <Slider
              label="Velocidade"
              value={light.speed}
              min={1}
              max={10}
              step={1}
              onChange={(speed) => onChange({ speed })}
            />
            <Slider
              label="Intensidade"
              value={light.strength}
              min={1}
              max={10}
              step={1}
              onChange={(strength) => onChange({ strength })}
            />
          </>
        )}
        <label className="col-span-2 flex items-center gap-2">
          <input
            type="checkbox"
            checked={light.walls}
            onChange={(e) => onChange({ walls: e.target.checked })}
            className="accent-accent"
          />
          Paredes bloqueiam esta luz
        </label>
      </div>
    </div>
  )
}

/** The Mestre's right click (or double click) on a light on the map. */
export function LightMenu({
  light,
  units,
  at,
  onChange,
  onDelete,
  onClose,
}: {
  light: LightData
  units: string
  at: { x: number; y: number }
  onChange: (data: LightData) => void
  onDelete: () => void
  onClose: () => void
}) {
  return (
    <Popover at={at} width={300} onClose={onClose}>
      <LightFields
        light={light}
        units={units}
        onChange={(patch) => onChange({ ...light, ...patch })}
      />
      <div className="border-border flex flex-col border-t pt-1">
        <button
          type="button"
          className="hover:bg-surface-3 flex items-center gap-2 rounded-md px-2 py-1.5 text-left"
          onClick={() => onChange({ ...light, off: !light.off })}
        >
          {light.off ? <Lightbulb className="size-4" /> : <LightbulbOff className="size-4" />}
          {light.off ? 'Acender' : 'Apagar a luz'}
        </button>
        <button
          type="button"
          className={danger}
          onClick={() => {
            onDelete()
            onClose()
          }}
        >
          <Trash2 className="size-4" /> Remover do mapa
        </button>
      </div>
    </Popover>
  )
}
