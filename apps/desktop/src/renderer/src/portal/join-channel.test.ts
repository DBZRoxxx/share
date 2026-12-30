import type { PortalChannel, PortalSummary } from '@share/shared/portal'
import { describe, expect, it, vi } from 'vitest'
import { callTarget } from './join-channel'

vi.mock('@/stores/call', () => ({}))
vi.mock('@/stores/nav', () => ({}))

const portal = { id: 'p', name: 'Portal' } as PortalSummary
const channel = (kind: PortalChannel['kind']) => ({ id: 'c', name: 'Canal', kind }) as PortalChannel

describe('callTarget', () => {
  it('says a mesa is a mesa (muting Jogadores depends on it)', () => {
    expect(callTarget(portal, channel('table'), 'r')).toMatchObject({
      kind: 'portal',
      portalId: 'p',
      channelId: 'c',
      roomId: 'r',
      channelKind: 'table',
    })
  })

  it('leaves a voice channel as one', () => {
    expect(callTarget(portal, channel('voice'), 'r').channelKind).toBeUndefined()
  })
})
