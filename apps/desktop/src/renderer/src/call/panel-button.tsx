import { Loader2 } from 'lucide-react'
import { type ComponentProps, type ReactNode } from 'react'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

/** A wide button of the panel's second row (camera, screen, sounds). */
export function PanelButton({
  label,
  shortcut,
  active,
  danger,
  busy,
  children,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'children'> & {
  label: string
  shortcut?: string
  active?: boolean
  danger?: boolean
  busy?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip content={label} shortcut={shortcut}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        {...rest}
        disabled={busy || rest.disabled}
        className={cn(
          'flex h-9 flex-1 items-center justify-center rounded-lg transition-colors disabled:opacity-60 [&_svg]:size-4',
          danger
            ? 'bg-danger/15 text-danger hover:bg-danger/25'
            : active
              ? 'bg-accent text-accent-fg hover:bg-accent-hover'
              : 'bg-surface-3 text-fg hover:bg-surface-3/70',
          className,
        )}
      >
        {busy ? <Loader2 className="animate-spin" /> : children}
      </button>
    </Tooltip>
  )
}
