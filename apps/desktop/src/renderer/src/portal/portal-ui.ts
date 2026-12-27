import type { ChannelKind, PortalChannel } from '@share/shared/portal'
import { create } from 'zustand'

export type SettingsTab = 'general' | 'classes' | 'members' | 'bans' | 'invites' | 'danger'
export type ChannelDialogTab = 'general' | 'permissions'

/** Panels and dialogs of the open Portal. */
interface PortalUiState {
  membersOpen: boolean
  inviteOpen: boolean
  settingsTab: SettingsTab | null
  /** The Class open in the Classes section (null: the list). */
  classId: string | null
  channelDialog: { kind: ChannelKind } | { channel: PortalChannel; tab?: ChannelDialogTab } | null
  switcherOpen: boolean
  /** "Nova mesa" dialog. */
  newTableOpen: boolean
  /** Mesa settings dialog for this mesa (channel id). */
  tableSettings: string | null
  toggleMembers: () => void
  set: (partial: Partial<Omit<PortalUiState, 'set' | 'toggleMembers'>>) => void
}

export const usePortalUi = create<PortalUiState>()((set) => ({
  membersOpen: true,
  inviteOpen: false,
  settingsTab: null,
  classId: null,
  channelDialog: null,
  switcherOpen: false,
  newTableOpen: false,
  tableSettings: null,
  toggleMembers: () => set((s) => ({ membersOpen: !s.membersOpen })),
  set: (partial) => set(partial),
}))
