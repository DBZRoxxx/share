import { useRoomContext } from '@livekit/components-react'
import { Loader2 } from 'lucide-react'
import { useCallMentions, useClearVoiceMentions } from '@/portal/call-mentions'
import { SidePanel } from '@/room/side-panel'
import { Stage } from '@/room/stage'
import { useRoomChatBackend } from '@/room/use-chat'
import { useCall } from '@/stores/call'

/**
 * The call on screen: everyone's tiles, the side panel (call chat,
 * music). The call's own controls are in the sidebar's VoicePanel. Used by voice channels and Sussurro calls.
 */
export function InCall({
  label,
  liveChannelId,
}: {
  /** What the call is called in the chat placeholder ("Saguão", "Kai"). */
  label: string
  /** A voice channel's id: its stage offers Modo Live. */
  liveChannelId?: string
}) {
  const room = useRoomContext()
  const roomId = useCall((s) => s.target?.roomId ?? '')
  const reconnecting = useCall((s) => s.reconnecting)
  const portalId = useCall((s) => (s.target?.kind === 'portal' ? s.target.portalId : null))
  const channelId = useCall((s) => (s.target?.kind === 'portal' ? s.target.channelId : null))
  const mentions = useCallMentions(portalId, channelId)
  useClearVoiceMentions(portalId, channelId)
  const chat = useRoomChatBackend(room, roomId, label, mentions)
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
        <Stage liveChannelId={liveChannelId} />
        <SidePanel chat={chat} />
      </div>
    </div>
  )
}
