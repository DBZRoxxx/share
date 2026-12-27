import { P } from '@share/shared/permissions'
import type { PortalMember } from '@share/shared/portal'
import { Ban, PhoneOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { toast } from 'sonner'
import { confirmAction } from '@/components/confirm-dialog'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { portalPerms } from './permissions'

/** Where someone is: a Portal, and the voice channel they are in, if any. */
export interface MemberPlace {
  portalId: string
  channelId: string | null
}

const failed = (error: unknown) =>
  void toast.error(error instanceof Error ? error.message : 'Não deu certo.')

/** Asks, then takes someone out of the voice channel they are in. */
async function disconnect(place: MemberPlace, userId: string, name: string) {
  if (!place.channelId) return
  const ok = await confirmAction({
    title: `Desconectar ${name}?`,
    description: 'A pessoa sai do canal de voz agora, mas pode entrar de novo quando quiser.',
    action: 'Desconectar',
  })
  if (!ok) return
  try {
    await portalApi.disconnectVoice(place.channelId, userId)
    toast(`Você desconectou ${name} da voz.`)
  } catch (error) {
    failed(error)
  }
}

/** Asks, then bans someone from the Portal. */
export async function banMember(portalId: string, userId: string, name: string) {
  const ok = await confirmAction({
    title: `Banir ${name} do Portal?`,
    description:
      'A pessoa sai do Portal e nenhum convite a deixa voltar. As mensagens dela continuam. Você pode desfazer isso em Configurações do Portal → Banidos.',
    action: 'Banir',
  })
  if (!ok) return
  try {
    await portalApi.ban(portalId, userId)
    const store = usePortals.getState()
    await Promise.all([store.loadMembers(portalId), store.refreshPortal(portalId)])
    toast(`Você baniu ${name} do Portal.`)
  } catch (error) {
    failed(error)
  }
}

/** What the user may do to someone where they are. */
function useModeration(place: MemberPlace | null, userId: string) {
  const me = useAuth((s) => s.profile?.id)
  const portal = usePortals((s) => s.portals.find((p) => p.id === place?.portalId))
  const member = usePortals((s) =>
    place ? s.members[place.portalId]?.find((m) => m.userId === userId) : undefined,
  )
  if (!portal || !place || userId === me) return { canDisconnect: false, canBan: false }
  const perms = portalPerms(portal, me)
  return {
    canDisconnect: !!place.channelId && perms.has(P.MOVE_MEMBERS),
    canBan: !!member && perms.canBan(member),
  }
}

/** "Desconectar" and "Banir do Portal" for a right-click menu; nothing without permission. */
export function ModerationItems({
  place,
  userId,
  name,
}: {
  place: MemberPlace | null
  userId: string
  name: string
}) {
  const { canDisconnect, canBan } = useModeration(place, userId)
  if (!place || (!canDisconnect && !canBan)) return null
  return (
    <>
      <ContextMenuSeparator />
      {canDisconnect && (
        <ContextMenuItem
          className="text-danger"
          onSelect={() => void disconnect(place, userId, name)}
        >
          <PhoneOff /> Desconectar
        </ContextMenuItem>
      )}
      {canBan && (
        <ContextMenuItem
          className="text-danger"
          onSelect={() => void banMember(place.portalId, userId, name)}
        >
          <Ban /> Banir do Portal
        </ContextMenuItem>
      )}
    </>
  )
}

/** Right-click on a member in the member list; no menu when there is nothing to do. */
export function MemberMenu({
  place,
  member,
  children,
}: {
  place: MemberPlace
  member: PortalMember
  /** The element to right-click; it must accept a ref and props (asChild). */
  children: ReactNode
}) {
  const { canDisconnect, canBan } = useModeration(place, member.userId)
  if (!canDisconnect && !canBan) return children
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuLabel className="truncate">{member.nickname}</ContextMenuLabel>
        <ModerationItems place={place} userId={member.userId} name={member.nickname} />
      </ContextMenuContent>
    </ContextMenu>
  )
}
