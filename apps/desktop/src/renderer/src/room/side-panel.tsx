import { MessageCircle, X } from 'lucide-react'
import { useState, type PointerEvent as ReactPointerEvent } from 'react'
import { cn } from '@/lib/utils'
import { usePrefs } from '@/stores/prefs'
import { ChatProvider, type ChatBackend } from './chat-context'
import { ChatPanel } from './chat-panel'
import { useRoomUi } from './room-ui'

export const CHAT_MIN_WIDTH = 320
export const CHAT_MAX_WIDTH = 640

const clampWidth = (w: number) => Math.round(Math.min(CHAT_MAX_WIDTH, Math.max(CHAT_MIN_WIDTH, w)))

/**
 * The call's chat on the right, as wide as the user dragged it (its left
 * edge). Who is in the call shows under the channel in the Portal's sidebar;
 * the music and watch party have their own panel beside the stage.
 */
export function SidePanel({ chat }: { chat: ChatBackend }) {
  const panel = useRoomUi((s) => s.panel)
  const setPanel = useRoomUi((s) => s.setPanel)
  const saved = usePrefs((s) => s.chatWidth)
  // While dragging, the width lives here; it is saved when the drag ends.
  const [dragging, setDragging] = useState<number | null>(null)
  if (!panel) return null
  const width = clampWidth(dragging ?? saved)

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    let last = startWidth
    const move = (ev: PointerEvent) => {
      last = clampWidth(startWidth + (startX - ev.clientX))
      setDragging(last)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      usePrefs.getState().set({ chatWidth: last })
      setDragging(null)
    }
    document.body.style.cursor = 'col-resize'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const nudge = (delta: number) => usePrefs.getState().set({ chatWidth: clampWidth(width + delta) })

  return (
    <aside
      aria-label="Chat da call"
      style={{ width }}
      className="animate-fade-in border-border bg-surface relative flex shrink-0 flex-col border-l"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Largura do chat"
        aria-valuemin={CHAT_MIN_WIDTH}
        aria-valuemax={CHAT_MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={startResize}
        onDoubleClick={() => usePrefs.getState().set({ chatWidth: 420 })}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') nudge(20)
          else if (e.key === 'ArrowRight') nudge(-20)
          else return
          e.preventDefault()
        }}
        title="Arraste para mudar a largura (clique duas vezes para voltar ao padrão)"
        className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
      >
        <span
          className={cn(
            'bg-border h-10 w-1 rounded-full opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
            dragging !== null && 'bg-accent opacity-100',
          )}
        />
      </div>
      <div className="border-border flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <MessageCircle className="text-muted size-4" />
        <h2 className="text-sm font-semibold">Chat</h2>
        <button
          type="button"
          aria-label="Fechar o chat"
          onClick={() => setPanel(null)}
          className="text-muted hover:bg-surface-2 hover:text-fg ml-auto rounded-lg p-1.5"
        >
          <X className="size-4" />
        </button>
      </div>
      <ChatProvider value={chat}>
        <ChatPanel />
      </ChatProvider>
    </aside>
  )
}
