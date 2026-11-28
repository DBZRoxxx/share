import { describe, expect, it } from 'vitest'
import {
  activityLabel,
  effectivePresence,
  friendRequestSchema,
  presenceHeartbeatSchema,
} from './social'

const voice = { kind: 'voice' as const, portalName: 'Taverna', channelName: 'Saguão' }

describe('presence', () => {
  it('shows the chosen status only while the app is open', () => {
    expect(effectivePresence('ocupado', { activity: voice })).toEqual({
      status: 'ocupado',
      activity: voice,
    })
    expect(effectivePresence('online', null)).toEqual({ status: 'offline', activity: null })
  })

  it('treats "offline" as invisible', () => {
    expect(effectivePresence('offline', { activity: voice })).toEqual({
      status: 'offline',
      activity: null,
    })
  })

  it('labels activities', () => {
    expect(activityLabel(voice)).toBe('Em voz: Saguão · Taverna')
    expect(activityLabel({ kind: 'call' })).toBe('Em chamada')
    expect(activityLabel(null)).toBeNull()
  })

  it('validates heartbeats', () => {
    expect(presenceHeartbeatSchema.parse({})).toEqual({ activity: null })
    expect(
      presenceHeartbeatSchema.safeParse({
        activity: { kind: 'voice', portalName: '', channelName: 'x' },
      }).success,
    ).toBe(false)
    expect(presenceHeartbeatSchema.safeParse({ activity: { kind: 'dance' } }).success).toBe(false)
  })

  it('asks for companheiros by nickname', () => {
    expect(friendRequestSchema.parse({ nickname: '  Kai ' })).toEqual({ nickname: 'Kai' })
    expect(friendRequestSchema.safeParse({ nickname: 'a  b' }).success).toBe(false)
  })
})
