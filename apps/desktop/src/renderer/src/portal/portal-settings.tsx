import { P } from '@share/shared/permissions'
import type { PortalSummary } from '@share/shared/portal'
import { Ban, Mail, Shield, Trash2, UserRound, Users, X, type LucideIcon } from 'lucide-react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { usePortalPerms, type PortalPerms } from './permissions'
import { usePortalUi, type SettingsTab } from './portal-ui'
import { BansSection } from './settings/bans-section'
import { ClassesSection } from './settings/classes-section'
import { DangerSection } from './settings/danger-section'
import { GeneralSection } from './settings/general-section'
import { InvitesSection } from './settings/invites-section'
import { MembersSection } from './settings/members-section'

interface SectionDef {
  value: SettingsTab
  label: string
  icon: LucideIcon
  group: string
  /** Whether the user may open it. */
  allowed: (perms: PortalPerms) => boolean
  danger?: boolean
}

const SECTIONS: SectionDef[] = [
  {
    value: 'general',
    label: 'Perfil do Portal',
    icon: UserRound,
    group: 'Portal',
    allowed: (p) => p.has(P.MANAGE_PORTAL),
  },
  {
    value: 'members',
    label: 'Membros',
    icon: Users,
    group: 'Pessoas',
    allowed: (p) =>
      p.owner ||
      p.has(P.KICK_MEMBERS) ||
      p.has(P.BAN_MEMBERS) ||
      p.has(P.APPROVE_MEMBERS) ||
      p.has(P.MANAGE_CLASSES),
  },
  {
    value: 'classes',
    label: 'Classes',
    icon: Shield,
    group: 'Pessoas',
    allowed: (p) => p.has(P.MANAGE_CLASSES),
  },
  {
    value: 'bans',
    label: 'Banidos',
    icon: Ban,
    group: 'Pessoas',
    allowed: (p) => p.has(P.BAN_MEMBERS),
  },
  {
    value: 'invites',
    label: 'Convites',
    icon: Mail,
    group: 'Pessoas',
    allowed: (p) => p.has(P.MANAGE_INVITES),
  },
  {
    value: 'danger',
    label: 'Apagar o Portal',
    icon: Trash2,
    group: 'Perigo',
    allowed: (p) => p.owner,
    danger: true,
  },
]

/**
 * Portal settings, large like Discord's server settings: sections at the left
 * (only those the user's Classes allow), the open one at the right.
 */
export function PortalSettingsDialog({ portal }: { portal: PortalSummary }) {
  const tab = usePortalUi((s) => s.settingsTab)
  const perms = usePortalPerms(portal)
  const close = () => usePortalUi.getState().set({ settingsTab: null, classId: null })
  const sections = SECTIONS.filter((s) => s.allowed(perms))
  const current = sections.find((s) => s.value === tab) ?? sections[0]
  const groups = [...new Set(sections.map((s) => s.group))]
  return (
    <Dialog open={!!tab && !!current} onOpenChange={(o) => !o && close()}>
      {tab && current && (
        <DialogContent
          title="Configurações do Portal"
          description={portal.name}
          hideHeader
          className="h-[min(860px,calc(100vh-4rem))] w-[min(1180px,calc(100vw-4rem))] overflow-hidden"
        >
          <Tabs
            value={current.value}
            onValueChange={(v) =>
              usePortalUi.getState().set({ settingsTab: v as SettingsTab, classId: null })
            }
            orientation="vertical"
            className="flex min-h-0 flex-1"
          >
            <aside className="border-border bg-bg/40 flex w-60 shrink-0 flex-col overflow-y-auto border-r p-3 pt-6">
              <p className="truncate px-2.5 pb-3 text-xs font-semibold tracking-wide uppercase">
                {portal.name}
              </p>
              <TabsList className="flex flex-col gap-0.5 bg-transparent p-0">
                {groups.map((group, gi) => (
                  <div key={group} className={cn('flex flex-col gap-0.5', gi > 0 && 'mt-3')}>
                    <p className="text-muted px-2.5 pb-1 text-[11px] font-semibold">{group}</p>
                    {sections
                      .filter((s) => s.group === group)
                      .map(({ value, label, icon: Icon, danger }) => (
                        <TabsTrigger
                          key={value}
                          value={value}
                          className={cn(
                            'hover:bg-surface-2 flex w-full items-center gap-2.5 px-2.5 py-2 text-left',
                            danger && 'text-danger data-[state=active]:text-danger',
                          )}
                        >
                          <Icon className="size-4 shrink-0" aria-hidden="true" /> {label}
                        </TabsTrigger>
                      ))}
                  </div>
                ))}
              </TabsList>
            </aside>
            <div className="relative flex min-w-0 flex-1 flex-col">
              <DialogClose
                className="text-muted hover:bg-surface-2 hover:text-fg absolute top-4 right-4 z-10 rounded-lg p-1.5 transition-colors"
                aria-label="Fechar"
              >
                <X className="size-5" />
              </DialogClose>
              <div className="min-h-0 flex-1 overflow-y-auto px-10 pt-10 pb-10">
                <div
                  className={cn('mx-auto', current.value === 'classes' ? 'max-w-4xl' : 'max-w-2xl')}
                >
                  <h2 className="mb-6 text-xl font-semibold">{current.label}</h2>
                  <TabsContent value="general" className="outline-none">
                    <GeneralSection portal={portal} />
                  </TabsContent>
                  <TabsContent value="classes" className="outline-none">
                    <ClassesSection portal={portal} />
                  </TabsContent>
                  <TabsContent value="members" className="outline-none">
                    <MembersSection portal={portal} />
                  </TabsContent>
                  <TabsContent value="bans" className="outline-none">
                    <BansSection portal={portal} />
                  </TabsContent>
                  <TabsContent value="invites" className="outline-none">
                    <InvitesSection portal={portal} />
                  </TabsContent>
                  <TabsContent value="danger" className="outline-none">
                    <DangerSection portal={portal} onDone={close} />
                  </TabsContent>
                </div>
              </div>
            </div>
          </Tabs>
        </DialogContent>
      )}
    </Dialog>
  )
}
