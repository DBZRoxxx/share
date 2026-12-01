import { cn } from '@/lib/utils'

/** The red count of unread mentions, on a Portal's icon and beside a channel's name. */
export function MentionBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label={`${count} ${count === 1 ? 'menção não lida' : 'menções não lidas'}`}
      className={cn(
        'bg-danger ring-bg flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] leading-none font-bold text-white tabular-nums ring-[3px]',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}
