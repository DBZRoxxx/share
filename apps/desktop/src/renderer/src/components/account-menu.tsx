import { PROFILE_STATUSES, type ProfileStatus } from '@share/shared'
import { LogOut, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { STATUS_LABEL, StatusDot } from '@/components/account-ui'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/primitives'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useSettingsUi } from '@/stores/settings-ui'

/**
 * The signed-in user: change status, edit profile, sign out. In the title bar,
 * or (variant "panel") at the bottom of a sidebar, like Discord.
 */
export function AccountMenu({ variant = 'titlebar' }: { variant?: 'titlebar' | 'panel' }) {
  const profile = useAuth((s) => s.profile)
  const status = useAuth((s) => s.status)
  const updateProfile = useAuth((s) => s.updateProfile)
  const signOut = useAuth((s) => s.signOut)
  if (!profile || status !== 'ready') return null

  const setStatus = (value: string) =>
    void updateProfile({ status: value as ProfileStatus }).catch((e: unknown) =>
      toast.error(e instanceof Error ? e.message : 'Não foi possível mudar o status.'),
    )

  return (
    <Menu>
      <MenuTrigger asChild>
        {variant === 'panel' ? (
          <button
            type="button"
            aria-label={`Sua conta: ${profile.nickname}, ${STATUS_LABEL[profile.status]}`}
            className="hover:bg-surface-3 flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 text-left transition-colors"
          >
            <span className="relative shrink-0">
              <NameAvatar
                seed={profile.id}
                name={profile.nickname}
                src={profile.avatarUrl}
                size="sm"
              />
              <StatusDot
                status={profile.status}
                ringClassName="border-surface-2"
                className="absolute -right-0.5 -bottom-0.5 size-3"
              />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{profile.nickname}</span>
              <span className="text-muted block truncate text-xs">
                {STATUS_LABEL[profile.status]}
              </span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Sua conta: ${profile.nickname}, ${STATUS_LABEL[profile.status]}`}
            className="no-drag hover:bg-surface-2 relative flex h-8 items-center gap-2 rounded-md pr-2 pl-1 transition-colors"
          >
            <span className="relative">
              <NameAvatar
                seed={profile.id}
                name={profile.nickname}
                src={profile.avatarUrl}
                size="xs"
              />
              <StatusDot
                status={profile.status}
                ringClassName="border-bg"
                className="absolute -right-0.5 -bottom-0.5 size-3"
              />
            </span>
            <span className="max-w-[160px] truncate text-xs font-medium">{profile.nickname}</span>
          </button>
        )}
      </MenuTrigger>
      <MenuContent
        side={variant === 'panel' ? 'top' : 'bottom'}
        align={variant === 'panel' ? 'start' : 'end'}
        className="w-56"
      >
        <MenuLabel>Status</MenuLabel>
        <MenuRadioGroup value={profile.status} onValueChange={setStatus}>
          {PROFILE_STATUSES.map((s) => (
            <MenuRadioItem key={s} value={s}>
              <span className="flex items-center gap-2">
                <StatusDot status={s} ringClassName="border-surface-2" />
                {STATUS_LABEL[s]}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem
          onSelect={() => {
            useSettingsUi.getState().setTab('profile')
            useSettingsUi.getState().setOpen(true)
          }}
        >
          <UserRound className="size-4" /> Editar perfil
        </MenuItem>
        <MenuItem onSelect={() => void signOut()} className="text-danger">
          <LogOut className="size-4" /> Sair da conta
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
