import { cn } from '@/lib/utils'
import { useSocialBadge } from '@/stores/friends'
import { useNav } from '@/stores/nav'
import { portalHasUnread, usePortals } from '@/stores/portals'

/** "Portais | Companheiros | Personagens" in the title bar of the home screens. */
export function HomeTabs({ current }: { current: 'portals' | 'friends' | 'characters' }) {
  const social = useSocialBadge()
  const portalsUnread = usePortals((s) => s.portals.some(portalHasUnread))
  const tabs = [
    { id: 'portals' as const, label: 'Portais', dot: portalsUnread, count: 0 },
    { id: 'friends' as const, label: 'Companheiros', dot: false, count: social },
    { id: 'characters' as const, label: 'Personagens', dot: false, count: 0 },
  ]
  const go = (id: (typeof tabs)[number]['id']) => {
    const nav = useNav.getState()
    if (id === 'portals') nav.goPortals()
    else if (id === 'friends') nav.openFriends()
    else nav.goCharacters()
  }
  return (
    <nav aria-label="Seções" className="no-drag flex items-center gap-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-current={current === t.id ? 'page' : undefined}
          onClick={() => go(t.id)}
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors',
            current === t.id
              ? 'bg-surface-2 text-fg'
              : 'text-muted hover:bg-surface-2 hover:text-fg',
          )}
        >
          {t.label}
          {t.count > 0 && (
            <span className="bg-accent text-accent-fg flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px]">
              {t.count > 99 ? '99+' : t.count}
            </span>
          )}
          {t.dot && current !== t.id && <span className="bg-fg size-1.5 rounded-full" />}
        </button>
      ))}
    </nav>
  )
}
