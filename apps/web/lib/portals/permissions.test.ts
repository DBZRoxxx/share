import { describe, expect, it } from 'vitest'
import {
  canChangeRole,
  canDeletePortal,
  canInvite,
  canLeave,
  canManageChannels,
  canRemove,
  canRevokeInvite,
  canView,
  type Membership,
} from './permissions'

const m = (userId: string, extra: Partial<Membership> = {}): Membership => ({
  userId,
  role: 'member',
  pending: false,
  owner: false,
  ...extra,
})
const owner = m('owner', { role: 'admin', owner: true })
const admin = m('admin', { role: 'admin' })
const member = m('member')
const waiting = m('waiting', { pending: true })

describe('portal permissions', () => {
  it('only active members see the Portal', () => {
    expect(canView(member)).toBe(true)
    expect(canView(waiting)).toBe(false)
    expect(canView(null)).toBe(false)
  })

  it('admins manage channels', () => {
    expect(canManageChannels(admin)).toBe(true)
    expect(canManageChannels(member)).toBe(false)
    expect(canManageChannels(m('x', { role: 'admin', pending: true }))).toBe(false)
  })

  it('invites follow the policy', () => {
    expect(canInvite(member, 'admins')).toBe(false)
    expect(canInvite(member, 'members')).toBe(true)
    expect(canInvite(admin, 'admins')).toBe(true)
    expect(canInvite(waiting, 'members')).toBe(false)
    expect(canRevokeInvite(member, 'member')).toBe(true)
    expect(canRevokeInvite(member, 'admin')).toBe(false)
    expect(canRevokeInvite(admin, 'member')).toBe(true)
  })

  it('nobody changes the owner or themselves', () => {
    expect(canChangeRole(admin, member)).toBe(true)
    expect(canChangeRole(admin, owner)).toBe(false)
    expect(canChangeRole(admin, admin)).toBe(false)
    expect(canChangeRole(member, admin)).toBe(false)
    expect(canRemove(admin, owner)).toBe(false)
    expect(canRemove(owner, admin)).toBe(true)
    expect(canRemove(admin, waiting)).toBe(true)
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
