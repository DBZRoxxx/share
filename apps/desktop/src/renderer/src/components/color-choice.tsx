import { X } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Picking a color: none (or the usual one), those offered, or any other. */
export function ColorChoice({
  value,
  onChange,
  colors,
  none,
  usual,
  disabled,
}: {
  value: string | null
  onChange: (color: string | null) => void
  colors: readonly string[]
  /** What choosing no color is called. */
  none: string
  /** The color that no choice gives, when there is one. */
  usual?: string
  disabled?: boolean
}) {
  const other = value !== null && !colors.includes(value)
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Cor">
      <button
        type="button"
        role="radio"
        aria-checked={value === null}
        aria-label={none}
        title={none}
        disabled={disabled}
        onClick={() => onChange(null)}
        className={cn(
          'flex size-8 items-center justify-center rounded-lg',
          usual
            ? 'ring-offset-2 ring-offset-[var(--color-surface)]'
            : 'border-border bg-surface-2 border',
          value === null && 'ring-accent ring-2',
        )}
        style={usual ? { background: usual } : undefined}
      >
        {!usual && <X className="text-muted size-4" />}
      </button>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={`Cor ${color}`}
          disabled={disabled}
          onClick={() => onChange(color)}
          className={cn(
            'size-8 rounded-lg ring-offset-2 ring-offset-[var(--color-surface)] transition',
            value === color ? 'ring-accent ring-2' : 'hover:scale-110',
          )}
          style={{ background: color }}
        />
      ))}
      <label
        title="Outra cor"
        className={cn(
          'border-border relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-lg border',
          other && 'ring-accent ring-2',
        )}
        style={{
          background: other ? value : 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
        }}
      >
        <input
          type="color"
          disabled={disabled}
          value={value ?? usual ?? '#e0a43a'}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          className="absolute inset-0 cursor-pointer opacity-0"
          aria-label="Outra cor"
        />
      </label>
    </div>
  )
}
