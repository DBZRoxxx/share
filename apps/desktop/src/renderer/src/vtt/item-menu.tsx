import type { VttItem } from '@share/shared/vtt'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { Swatches } from './tool-options'

/** Right click on a drawing or an area: its color, line, fill, and delete. */
export function ItemMenu({
  item,
  gm,
  at,
  onChange,
  onDelete,
  onClose,
}: {
  item: Extract<VttItem, { kind: 'drawing' | 'template' }>
  gm: boolean
  at: { x: number; y: number }
  onChange: (patch: Record<string, unknown>, hidden?: boolean) => void
  onDelete: () => void
  onClose: () => void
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

  const left = Math.min(at.x, window.innerWidth - 230)
  const top = Math.min(at.y, window.innerHeight - 220)
  const button = 'hover:bg-surface-3 flex items-center gap-2 rounded-md px-2 py-1.5 text-left'
  const drawing = item.kind === 'drawing' ? item.data : null

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="border-border bg-surface-2 fixed z-50 flex w-56 flex-col gap-2 rounded-xl border p-2 text-sm shadow-2xl"
      style={{ left, top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <p className="text-muted px-1 text-xs">{item.kind === 'template' ? 'Área' : 'Desenho'}</p>
      <Swatches
        value={item.kind === 'template' ? item.data.color : item.data.stroke}
        onPick={(color) =>
          onChange(
            item.kind === 'template'
              ? { color }
              : { stroke: color, ...(item.data.fill ? { fill: color } : {}) },
          )
        }
      />
      {drawing && drawing.shape !== 'text' && (
        <label className="flex items-center gap-2 px-1 text-xs">
          <span className="text-muted w-16">Espessura</span>
          <input
            type="range"
            min={1}
            max={40}
            value={drawing.strokeWidth}
            onChange={(e) => onChange({ strokeWidth: Number(e.target.value) })}
            className="flex-1"
          />
        </label>
      )}
      {drawing &&
        (drawing.shape === 'rect' ||
          drawing.shape === 'ellipse' ||
          drawing.shape === 'polygon') && (
          <label className="flex items-center gap-2 px-1 text-xs">
            <input
              type="checkbox"
              checked={!!drawing.fill}
              onChange={(e) => onChange({ fill: e.target.checked ? drawing.stroke : null })}
              className="accent-accent"
            />
            Preencher
          </label>
        )}
      <div className="border-border flex flex-col border-t pt-1">
        {gm && (
          <button type="button" className={button} onClick={() => onChange({}, !item.hidden)}>
            {item.hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            {item.hidden ? 'Mostrar aos jogadores' : 'Ocultar dos jogadores'}
          </button>
        )}
        <button
          type="button"
          className={cn(button, 'text-danger')}
          onClick={() => {
            onDelete()
            onClose()
          }}
        >
          <Trash2 className="size-4" /> Apagar
        </button>
      </div>
    </div>,
    document.body,
  )
}
