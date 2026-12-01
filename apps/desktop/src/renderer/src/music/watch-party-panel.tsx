import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRoomUi } from '@/room/room-ui'
import { useCurrentItem } from './music-store'
import { MusicPanel } from './music-panel'

/**
 * Music and watch party: what's playing, the controls and the queue. Its own
 * panel docked beside the stage, apart from the call's chat, so both can be
 * open at once.
 */
export function WatchPartyPanel({ className }: { className?: string }) {
  const item = useCurrentItem()
  return (
    <section
      aria-label="Música e watch party"
      className={cn(
        'animate-fade-in border-border bg-surface flex w-80 shrink-0 flex-col overflow-hidden rounded-2xl border',
        className,
      )}
    >
      <div className="flex items-center gap-2 py-2.5 pr-2 pl-4">
        <h2 className="text-sm font-semibold">
          {!item ? 'Música e watch party' : item.mode === 'video' ? 'Watch party' : 'Música'}
        </h2>
        {item && (
          <span className="text-accent text-[10px] font-semibold tracking-wider">TOCANDO</span>
        )}
        <button
          type="button"
          aria-label="Fechar música e watch party"
          onClick={() => useRoomUi.getState().setMusicOpen(false)}
          className="text-muted hover:bg-surface-2 hover:text-fg ml-auto rounded-lg p-1.5"
        >
          <X className="size-4" />
        </button>
      </div>
      <MusicPanel />
    </section>
  )
}
