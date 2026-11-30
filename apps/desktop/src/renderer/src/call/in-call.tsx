import { useRoomContext } from '@livekit/components-react'
import { Loader2 } from 'lucide-react'
import { ControlBar } from '@/room/control-bar'
import { SidePanel } from '@/room/side-panel'
import { Stage } from '@/room/stage'
import { useRoomChatBackend } from '@/room/use-chat'
import { useCall, type CallStatus } from '@/stores/call'

/**
 * The call on screen: everyone's tiles, the side panel (call chat, people,
 * music) and the controls. Used by voice channels and Sussurro calls.
 */
export function InCall({
  label,
  controller,
  onInvite,
}: {
  /** What the call is called in the chat placeholder ("Saguão", "Kai"). */
  label: string
  controller: Extract<CallStatus, { state: 'connected' }>['controller']
  onInvite?: () => void
}) {
  const room = useRoomContext()
  const roomId = useCall((s) => s.target?.roomId ?? '')
  const reconnecting = useCall((s) => s.reconnecting)
  const chat = useRoomChatBackend(room, roomId, label)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {reconnecting && (
        <div
          className="bg-warning/15 text-warning flex items-center justify-center gap-2 py-1.5 text-sm"
          role="status"
        >
          <Loader2 className="size-4 animate-spin" /> Conexão instável — reconectando…
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Stage onInvite={onInvite} />
        <SidePanel onInvite={onInvite} chat={chat} />
      </div>
      <ControlBar controller={controller} onLeave={() => useCall.getState().leave()} />
    </div>
  )
}
