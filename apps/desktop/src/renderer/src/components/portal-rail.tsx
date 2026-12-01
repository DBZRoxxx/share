import type { InvitePreview, PortalSummary } from '@share/shared/portal'
import { Plus, Users, Volume2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { lastWhisperUserId, useSocialBadge } from '@/stores/friends'
import { useNav } from '@/stores/nav'
import { portalHasUnread, portalMentions, usePortals } from '@/stores/portals'
import { MentionBadge } from './mention-badge'
import { PortalIcon } from './portal-icon'
import { Tooltip } from './ui/primitives'

/**
 * The column on the far left, like Discord's: Amigos on top, then every
 * Portal, then joining or opening one. Always there, so moving between them
 * never needs another screen first.
 */
export function PortalRail({
  invited = null,
}: {
  /** A Portal the user was invited to and hasn't joined: shown selected, apart. */
  invited?: InvitePreview['portal'] | null
} = {}) {
  const view = useNav((s) => s.view)
  const portals = usePortals((s) => s.portals)
  const voice = usePortals((s) => s.voice)
  const social = useSocialBadge()
  const nav = useNav.getState()
  const newActive = view.name === 'newPortal'

  return (
    <nav
      aria-label="Portais e Amigos"
      className="border-border bg-bg flex w-[72px] shrink-0 [scrollbar-width:none] flex-col items-center gap-2 overflow-y-auto border-r py-3 [&::-webkit-scrollbar]:hidden"
    >
      <RailItem
        label="Amigos"
        hint={social > 0 ? `${social} ${social === 1 ? 'novidade' : 'novidades'}` : undefined}
        active={view.name === 'friends'}
        onClick={() => nav.openFriends(lastWhisperUserId())}
        badge={social}
      >
        <span
          className={cn(
            'flex size-12 items-center justify-center transition-all',
            view.name === 'friends'
              ? 'bg-accent text-accent-fg rounded-2xl'
              : 'bg-surface-2 text-fg group-hover:bg-accent group-hover:text-accent-fg rounded-3xl group-hover:rounded-2xl',
          )}
        >
          <Users className="size-5" />
        </span>
      </RailItem>

      <span className="bg-surface-2 my-0.5 h-0.5 w-8 shrink-0 rounded-full" aria-hidden="true" />

      {portals.map((p) => (
        <PortalItem
          key={p.id}
          portal={p}
          active={view.name === 'portal' && view.portalId === p.id}
          inVoice={p.channels.reduce((n, c) => n + (voice[c.id]?.length ?? 0), 0)}
        />
      ))}

      {invited && !portals.some((p) => p.id === invited.id) && (
        <RailItem label={invited.name} hint="Convite" active onClick={() => undefined}>
          <PortalIcon
            name={invited.name}
            iconUrl={invited.iconUrl}
            hue={invited.iconHue}
            className="ring-accent/60 size-12 rounded-2xl text-base opacity-70 ring-2"
          />
        </RailItem>
      )}

      <RailItem label="Criar um Portal" active={newActive} onClick={() => nav.goNewPortal()}>
        <span
          className={cn(
            'text-accent flex size-12 items-center justify-center border border-dashed transition-all',
            newActive
              ? 'border-accent bg-accent/15 rounded-2xl'
              : 'border-surface-3 group-hover:border-accent group-hover:bg-accent/10 rounded-3xl group-hover:rounded-2xl',
          )}
        >
          <Plus className="size-5" />
        </span>
      </RailItem>
    </nav>
  )
}

function PortalItem({
  portal,
  active,
  inVoice,
}: {
  portal: PortalSummary
  active: boolean
  inVoice: number
}) {
  const unread = portalHasUnread(portal)
  const mentions = portalMentions(portal)
  const hint = [
    inVoice > 0 ? `${inVoice} na voz` : null,
    mentions > 0
      ? `${mentions} ${mentions === 1 ? 'menção' : 'menções'}`
      : unread && !active
        ? 'Mensagens novas'
        : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <RailItem
      label={portal.name}
      hint={hint || undefined}
      active={active}
      unread={unread}
      onClick={() => useNav.getState().openPortal(portal.id)}
    >
      <span className="relative">
        <PortalIcon
          name={portal.name}
          iconUrl={portal.iconUrl}
          hue={portal.iconHue}
          className={cn(
            'size-12 text-base transition-all',
            active ? 'rounded-2xl' : 'rounded-3xl group-hover:rounded-2xl',
          )}
        />
        {inVoice > 0 && (
          <span
            className="bg-success text-bg ring-bg absolute -top-1 -right-1 flex size-[18px] items-center justify-center rounded-full ring-[3px]"
            aria-hidden="true"
          >
            <Volume2 className="size-2.5" strokeWidth={3} />
          </span>
        )}
        {mentions > 0 && <MentionBadge count={mentions} className="absolute -right-1 -bottom-1" />}
      </span>
    </RailItem>
  )
}

/** One button of the rail, with the white pill on its left (selected, unread, hover). */
function RailItem({
  label,
  hint,
  active,
  unread = false,
  badge = 0,
  onClick,
  children,
}: {
  label: string
  hint?: string
  active: boolean
  unread?: boolean
  badge?: number
  onClick: () => void
  children: ReactNode
}) {
  return (
    <div className="group relative flex w-full shrink-0 justify-center">
      <span
        aria-hidden="true"
        className={cn(
          'bg-fg absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full transition-all',
          active ? 'h-10' : unread ? 'h-2 group-hover:h-5' : 'h-0 group-hover:h-5',
        )}
      />
      <Tooltip
        side="right"
        content={
          <span className="flex flex-col">
            <span className="text-sm font-semibold">{label}</span>
            {hint && <span className="text-muted text-xs">{hint}</span>}
          </span>
        }
      >
        <button
          type="button"
          onClick={onClick}
          aria-label={hint ? `${label}: ${hint}` : label}
          aria-current={active ? 'page' : undefined}
          className="relative rounded-2xl"
        >
          {children}
          {badge > 0 && (
            <span className="bg-accent text-accent-fg ring-bg absolute -right-1 -bottom-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-bold ring-[3px]">
              {badge > 99 ? '99+' : badge}
            </span>
          )}
        </button>
      </Tooltip>
    </div>
  )
}
