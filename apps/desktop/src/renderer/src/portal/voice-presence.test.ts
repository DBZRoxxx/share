import type { PortalSummary, VoiceParticipant } from '@share/shared/portal'
import { describe, expect, it } from 'vitest'
import { findVoicePresence } from './voice-presence'

const portal = (id: string, channelIds: string[]): PortalSummary =>
  ({
    id,
    channels: channelIds.map((c) => ({ id: c, kind: 'voice' })),
  }) as unknown as PortalSummary

const person = (identity: string, screen = false): VoiceParticipant => ({
  identity,
  name: identity,
  avatarUrl: null,
  muted: false,
  deafened: false,
  camera: false,
  screen,
})

describe('findVoicePresence', () => {
  const portals = [portal('p1', ['v1', 'v2']), portal('p2', ['v3'])]

  it('finds the channel someone is in', () => {
    const found = findVoicePresence({ v2: [person('a'), person('b')] }, portals, 'b')
    expect(found?.portal.id).toBe('p1')
    expect(found?.channel.id).toBe('v2')
    expect(found?.participant.identity).toBe('b')
  })

  it('is null when they are in no channel the user sees', () => {
    expect(findVoicePresence({ v1: [person('a')], other: [person('b')] }, portals, 'b')).toBeNull()
  })

  it('prefers the channel where they share their screen', () => {
    const found = findVoicePresence({ v1: [person('b')], v3: [person('b', true)] }, portals, 'b')
    expect(found?.channel.id).toBe('v3')
    expect(found?.participant.screen).toBe(true)
  })
})
