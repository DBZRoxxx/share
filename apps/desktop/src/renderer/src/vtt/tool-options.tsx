import type { DrawingShape, TemplateShape, VttScene } from '@share/shared/vtt'
import {
  Circle,
  Minus,
  PenLine,
  Pentagon,
  RectangleHorizontal,
  Square,
  Triangle,
  Type,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { DrawStyle, WallPreset } from './engine'
import { SceneLighting } from './scene-lighting'

export interface ToolPrefs {
  draw: { shape: DrawingShape; style: DrawStyle }
  template: { shape: TemplateShape; color: string; angle: number; width: number }
  wall: WallKind
}

const wall = (over: Partial<WallPreset> = {}): WallPreset => ({
  move: 'normal',
  sight: 'normal',
  light: 'normal',
  dir: 'both',
  threshold: 0,
  door: 'none',
  ...over,
})

/** The kinds of wall the Mestre draws, like Foundry's wall tools. */
export const WALL_KINDS = {
  wall: { label: 'Parede', hint: 'Bloqueia passar, ver e a luz', preset: wall() },
  terrain: {
    label: 'Terreno',
    hint: 'Só a segunda bloqueia visão e luz',
    preset: wall({ sight: 'limited', light: 'limited' }),
  },
  window: {
    label: 'Janela',
    hint: 'Bloqueia passar; visão e luz atravessam',
    preset: wall({ sight: 'none', light: 'none' }),
  },
  ethereal: {
    label: 'Etérea',
    hint: 'Deixa passar; bloqueia visão e luz',
    preset: wall({ move: 'none' }),
  },
  door: { label: 'Porta', hint: 'Abre e fecha', preset: wall({ door: 'door' }) },
  secret: { label: 'Porta secreta', hint: 'Só o Mestre a vê', preset: wall({ door: 'secret' }) },
} as const satisfies Record<string, { label: string; hint: string; preset: WallPreset }>
export type WallKind = keyof typeof WALL_KINDS

/** The kind a wall is, from what it does (custom: set by hand, like no preset). */
export function wallKindOf(w: WallPreset): WallKind | 'custom' {
  for (const kind of Object.keys(WALL_KINDS) as WallKind[]) {
    const p = WALL_KINDS[kind].preset
    if (
      p.move === w.move &&
      p.sight === w.sight &&
      p.light === w.light &&
      p.door === w.door &&
      w.dir === 'both'
    ) {
      return kind
    }
  }
  return 'custom'
}

export const COLORS = [
  '#e0a43a',
  '#ffffff',
  '#1a120a',
  '#e53935',
  '#43a047',
  '#1e88e5',
  '#8e24aa',
  '#fb8c00',
]

export const DEFAULT_DRAW: ToolPrefs['draw'] = {
  shape: 'free',
  style: { stroke: '#e0a43a', strokeWidth: 6, fill: null, fillAlpha: 0.3, fontSize: 48 },
}
export const DEFAULT_TEMPLATE: ToolPrefs['template'] = {
  shape: 'circle',
  color: '#e53935',
  angle: 53.13,
  width: 1.5,
}

const DRAW_SHAPES: { shape: DrawingShape; label: string; icon: ReactNode }[] = [
  { shape: 'free', label: 'Mão livre', icon: <PenLine /> },
  { shape: 'rect', label: 'Retângulo', icon: <RectangleHorizontal /> },
  { shape: 'ellipse', label: 'Elipse', icon: <Circle /> },
  { shape: 'polygon', label: 'Polígono (clique duplo fecha)', icon: <Pentagon /> },
  { shape: 'text', label: 'Texto', icon: <Type /> },
]

const TEMPLATE_SHAPES: { shape: TemplateShape; label: string; icon: ReactNode }[] = [
  { shape: 'circle', label: 'Círculo', icon: <Circle /> },
  { shape: 'cone', label: 'Cone', icon: <Triangle /> },
  { shape: 'ray', label: 'Linha', icon: <Minus /> },
  { shape: 'rect', label: 'Quadrado', icon: <Square /> },
]

/** The options of the drawing and area tools, next to the toolbar. */
export function ToolOptions({
  kind,
  prefs,
  scene,
  onChange,
}: {
  kind: 'draw' | 'template' | 'walls' | 'lights'
  prefs: ToolPrefs
  /** The scene on screen (the lights tool sets its darkness). */
  scene?: VttScene
  onChange: (prefs: ToolPrefs) => void
}) {
  const box = 'flex w-52 flex-col gap-2 rounded-xl bg-black/65 p-2 text-xs text-white backdrop-blur'
  if (kind === 'lights') {
    return (
      <div className={cn(box, 'w-60')}>
        {scene && <SceneLighting scene={scene} dark />}
        <p className="text-white/70">
          Clique no mapa para pôr uma luz. Arraste o ícone para mover; clique duplo ou botão direito
          configura. Os círculos mostram a luz plena e a penumbra.
        </p>
      </div>
    )
  }
  if (kind === 'walls') {
    return (
      <div className={box}>
        <div className="flex flex-col gap-0.5">
          {(Object.keys(WALL_KINDS) as WallKind[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={prefs.wall === k}
              onClick={() => onChange({ ...prefs, wall: k })}
              className={cn(
                'flex flex-col rounded-md px-2 py-1 text-left',
                prefs.wall === k ? 'bg-accent text-accent-fg' : 'hover:bg-white/15',
              )}
            >
              <span className="font-semibold">{WALL_KINDS[k].label}</span>
              <span className={prefs.wall === k ? 'opacity-80' : 'text-white/60'}>
                {WALL_KINDS[k].hint}
              </span>
            </button>
          ))}
        </div>
        <p className="text-white/60">
          Clique para encadear; clique duplo, Esc ou botão direito termina. Arraste uma ponta para
          mover. Shift solta do encaixe.
        </p>
      </div>
    )
  }
  const shapeButton = (active: boolean) =>
    cn(
      'flex size-8 items-center justify-center rounded-md [&_svg]:size-4',
      active ? 'bg-accent text-accent-fg' : 'hover:bg-white/15',
    )

  if (kind === 'template') {
    const t = prefs.template
    const set = (patch: Partial<ToolPrefs['template']>) =>
      onChange({ ...prefs, template: { ...t, ...patch } })
    return (
      <div className={box}>
        <div className="flex gap-1">
          {TEMPLATE_SHAPES.map((s) => (
            <button
              key={s.shape}
              type="button"
              title={s.label}
              aria-label={s.label}
              aria-pressed={t.shape === s.shape}
              onClick={() => set({ shape: s.shape })}
              className={shapeButton(t.shape === s.shape)}
            >
              {s.icon}
            </button>
          ))}
        </div>
        <Swatches value={t.color} onPick={(color) => set({ color })} />
        {t.shape === 'cone' && (
          <label className="flex items-center gap-2">
            <span className="w-16 text-white/70">Abertura</span>
            <input
              type="range"
              min={15}
              max={180}
              step={1}
              value={t.angle}
              onChange={(e) => set({ angle: Number(e.target.value) })}
              className="flex-1"
            />
            <span className="w-8 text-right tabular-nums">{Math.round(t.angle)}°</span>
          </label>
        )}
        {t.shape === 'ray' && (
          <label className="flex items-center gap-2">
            <span className="w-16 text-white/70">Largura</span>
            <input
              inputMode="decimal"
              value={t.width}
              onChange={(e) => {
                const n = Number(e.target.value.replace(',', '.'))
                if (n > 0) set({ width: n })
              }}
              className="h-7 w-16 rounded bg-white/10 px-1.5 outline-none"
            />
            <span className="text-white/60">na unidade da cena</span>
          </label>
        )}
        <p className="text-white/60">Arraste a partir da origem. Shift solta do encaixe.</p>
      </div>
    )
  }

  const d = prefs.draw
  const setStyle = (patch: Partial<DrawStyle>) =>
    onChange({ ...prefs, draw: { ...d, style: { ...d.style, ...patch } } })
  return (
    <div className={box}>
      <div className="flex gap-1">
        {DRAW_SHAPES.map((s) => (
          <button
            key={s.shape}
            type="button"
            title={s.label}
            aria-label={s.label}
            aria-pressed={d.shape === s.shape}
            onClick={() => onChange({ ...prefs, draw: { ...d, shape: s.shape } })}
            className={shapeButton(d.shape === s.shape)}
          >
            {s.icon}
          </button>
        ))}
      </div>
      <Swatches value={d.style.stroke} onPick={(stroke) => setStyle({ stroke })} />
      {d.shape === 'text' ? (
        <label className="flex items-center gap-2">
          <span className="w-16 text-white/70">Tamanho</span>
          <input
            type="range"
            min={16}
            max={160}
            step={2}
            value={d.style.fontSize}
            onChange={(e) => setStyle({ fontSize: Number(e.target.value) })}
            className="flex-1"
          />
        </label>
      ) : (
        <label className="flex items-center gap-2">
          <span className="w-16 text-white/70">Espessura</span>
          <input
            type="range"
            min={1}
            max={40}
            step={1}
            value={d.style.strokeWidth}
            onChange={(e) => setStyle({ strokeWidth: Number(e.target.value) })}
            className="flex-1"
          />
        </label>
      )}
      {(d.shape === 'rect' || d.shape === 'ellipse' || d.shape === 'polygon') && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={!!d.style.fill}
            onChange={(e) => setStyle({ fill: e.target.checked ? d.style.stroke : null })}
            className="accent-accent"
          />
          Preencher
        </label>
      )}
    </div>
  )
}

export function Swatches({ value, onPick }: { value: string; onPick: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Cor ${c}`}
          aria-pressed={value.toLowerCase() === c}
          onClick={() => onPick(c)}
          className={cn(
            'size-5 rounded-full border',
            value.toLowerCase() === c ? 'border-white ring-2 ring-white/60' : 'border-white/30',
          )}
          style={{ background: c }}
        />
      ))}
    </div>
  )
}
