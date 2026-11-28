import type { ChannelKind, PortalChannel } from '@share/shared/portal'
import { create } from 'zustand'

export type SettingsTab = 'general' | 'members' | 'invites' | 'danger'

/** Panels and dialogs of the open Portal. */
interface PortalUiState {
  membersOpen: boolean
  inviteOpen: boolean
  settingsTab: SettingsTab | null
  channelDialog: { kind: ChannelKind } | { channel: PortalChannel } | null
  switcherOpen: boolean
  toggleMembers: () => void
  set: (partial: Partial<Omit<PortalUiState, 'set' | 'toggleMembers'>>) => void
}

export const usePortalUi = create<PortalUiState>()((set) => ({
  membersOpen: true,
  inviteOpen: false,
  settingsTab: null,
  channelDialog: null,
  switcherOpen: false,
  toggleMembers: () => set((s) => ({ membersOpen: !s.membersOpen })),
  set: (partial) => set(partial),
}))
