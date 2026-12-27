import { has, P } from '@share/shared/permissions'
import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { useState, type DragEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { openChannelRow } from './join-channel'

/** Who is being dragged (drop targets cannot read a drag's data before the drop). */
let dragged: { userId: string; portalId: string; from: string } | null = null

/** Props that make a person in a voice channel draggable to another one. */
export const voiceDragProps = (portalId: string, from: string, userId: string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    dragged = { userId, portalId, from }
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-tavernly-person', userId)
  },
  onDragEnd: () => {
    dragged = null
  },
})

/** A voice channel or mesa in the sidebar: dropping a person on it moves them there. */
export function VoiceDropZone({
  portal,
  channel,
  children,
}: {
  portal: PortalSummary
  channel: PortalChannel
  children: ReactNode
}) {
  const [over, setOver] = useState(false)
  const accepts = () =>
    dragged?.portalId === portal.id &&
    dragged.from !== channel.id &&
    has(channel.permissions, P.CONNECT)
  return (
    <div
      className={cn('rounded-lg', over && 'bg-accent/15 ring-accent ring-1')}
      onDragOver={(e) => {
        if (!accepts()) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        setOver(false)
        if (!dragged || !accepts()) return
        e.preventDefault()
        const { userId, from } = dragged
        dragged = null
        if (userId === useAuth.getState().profile?.id) return openChannelRow(portal, channel)
        portalApi
          .moveVoice(from, userId, channel.id)
          .catch((error: unknown) =>
            toast.error(error instanceof Error ? error.message : 'Não deu para mover.'),
          )
      }}
    >
      {children}
    </div>
  )
}
