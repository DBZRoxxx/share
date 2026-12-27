import type { PortalChannel } from '@share/shared/portal'
import { Hash, Lock, Swords, Volume2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const ICONS = { text: Hash, voice: Volume2, table: Swords }

/** Leaves the bottom right corner of the icon free for the padlock, on any background. */
const CORNER_CUT = 'polygon(0 0, 100% 0, 100% 42%, 48% 42%, 48% 100%, 0 100%)'

/** The icon of a channel's kind, with a small padlock when it is private. */
export function ChannelIcon({
  channel,
  className,
}: {
  channel: Pick<PortalChannel, 'kind' | 'private'>
  /** Size and color. */
  className?: string
}) {
  const Icon = ICONS[channel.kind]
  if (!channel.private) return <Icon className={cn('size-4 shrink-0', className)} />
  return (
    <span className={cn('relative inline-flex size-4 shrink-0', className)}>
      <Icon className="size-full" style={{ clipPath: CORNER_CUT }} aria-hidden="true" />
      <Lock
        className="absolute -right-[8%] -bottom-[8%] size-[62%]"
        strokeWidth={3}
        role="img"
        aria-label="Privado"
      />
    </span>
  )
}
