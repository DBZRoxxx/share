import type { PortalClass } from '@share/shared/permissions'
import { Shield, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Colors offered when picking a Class color (plus any color). */
export const CLASS_COLORS = [
  '#e0a43a',
  '#e5534b',
  '#d4537e',
  '#a371f7',
  '#6e7cf0',
  '#3fa7d6',
  '#2fb59a',
  '#57ab5a',
  '#c7a23a',
  '#c96f3b',
  '#99a1ad',
  '#6b7280',
]

/** The Class's shield in its color (or the muted gray without one); @todos gets people. */
export function ClassIcon({ cls, className }: { cls: PortalClass; className?: string }) {
  if (cls.isDefault) return <Users className={cn('text-muted size-4 shrink-0', className)} />
  return (
    <Shield
      className={cn('size-4 shrink-0', !cls.color && 'text-muted', className)}
      style={cls.color ? { color: cls.color, fill: `${cls.color}33` } : undefined}
      aria-hidden="true"
    />
  )
}

/** A Class's name as a small chip, in its color. */
export function ClassChip({
  cls,
  onRemove,
  className,
}: {
  cls: PortalClass
  onRemove?: () => void
  className?: string
}) {
  return (
    <span
      className={cn(
        'border-border bg-surface-2 inline-flex max-w-full items-center gap-1.5 rounded-md border py-0.5 pr-1.5 pl-1 text-xs',
        className,
      )}
    >
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Tirar a classe ${cls.name}`}
          title="Tirar a classe"
          className="group/chip flex size-3 shrink-0 items-center justify-center rounded-full"
          style={{ background: cls.color ?? 'var(--color-muted)' }}
        >
          <span className="text-bg hidden text-[10px] leading-none font-bold group-hover/chip:block">
            ×
          </span>
        </button>
      ) : (
        <span
          className="size-3 shrink-0 rounded-full"
          style={{ background: cls.color ?? 'var(--color-muted)' }}
        />
      )}
      <span className="truncate">{cls.name}</span>
    </span>
  )
}
