import { ALL_PERMISSIONS, DEFAULT_EVERYONE, P } from '@share/shared/permissions'
import { describe, expect, it } from 'vitest'
import {
  canApprove,
  canCreateInvite,
  canDeletePortal,
  canLeave,
  canManageChannels,
  canRemove,
  canRevokeInvite,
  canView,
  type Membership,
} from './permissions'

const m = (userId: string, extra: Partial<Membership> = {}): Membership => ({
  userId,
  pending: false,
  owner: false,
  classIds: [],
  permissions: DEFAULT_EVERYONE,
  rank: Infinity,
  ...extra,
})
const owner = m('owner', { owner: true, permissions: ALL_PERMISSIONS, rank: -1 })
const admin = m('admin', { permissions: ALL_PERMISSIONS, rank: 0 })
const mod = m('mod', { permissions: DEFAULT_EVERYONE | P.KICK_MEMBERS, rank: 1 })
const member = m('member')
const waiting = m('waiting', { pending: true, permissions: ALL_PERMISSIONS })

describe('portal permissions', () => {
  it('only active members see the Portal', () => {
    expect(canView(member)).toBe(true)
    expect(canView(waiting)).toBe(false)
    expect(canView(null)).toBe(false)
  })

  it('follows the bits', () => {
    expect(canManageChannels(admin)).toBe(true)
    expect(canManageChannels(member)).toBe(false)
    expect(canManageChannels(waiting)).toBe(false)
    expect(canCreateInvite(member)).toBe(false)
    expect(canCreateInvite(m('x', { permissions: P.CREATE_INVITES }))).toBe(true)
    expect(canApprove(admin)).toBe(true)
    expect(canApprove(mod)).toBe(false)
  })

  it('revokes own invites, or all with Gerenciar convites', () => {
    expect(canRevokeInvite(member, 'member')).toBe(true)
    expect(canRevokeInvite(member, 'admin')).toBe(false)
    expect(canRevokeInvite(admin, 'member')).toBe(true)
  })

  it('removes only below the top Class', () => {
    expect(canRemove(admin, owner)).toBe(false)
    expect(canRemove(owner, admin)).toBe(true)
    expect(canRemove(mod, member)).toBe(true)
    expect(canRemove(mod, admin)).toBe(false)
    expect(canRemove(mod, m('peer', { rank: 1 }))).toBe(false)
    expect(canRemove(member, mod)).toBe(false)
    expect(canRemove(admin, admin)).toBe(false)
  })

  it('refuses requests with Aprovar entradas', () => {
    expect(canRemove(admin, waiting)).toBe(true)
    expect(canRemove(mod, waiting)).toBe(false)
    expect(canRemove(member, waiting)).toBe(false)
  })

  it('the owner deletes, everyone else may leave', () => {
    expect(canDeletePortal(owner)).toBe(true)
    expect(canDeletePortal(admin)).toBe(false)
    expect(canLeave(owner)).toBe(false)
    expect(canLeave(member)).toBe(true)
    expect(canLeave(waiting)).toBe(true)
  })
})
