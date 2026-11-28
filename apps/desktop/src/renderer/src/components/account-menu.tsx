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

/** The signed-in user in the title bar: change status, edit profile, sign out. */
export function AccountMenu() {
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
      </MenuTrigger>
      <MenuContent align="end" className="w-56">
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
