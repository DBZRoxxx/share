import { describe, expect, it } from 'vitest'
import {
  channelCreateSchema,
  channelNameSchema,
  formatInviteCode,
  inviteCreateSchema,
  parseInviteInput,
  portalCreateSchema,
  portalInviteDeepLink,
  portalInviteUrl,
  portalNameSchema,
  PORTAL_NAME_MAX,
  PORTAL_TEMPLATES,
} from './portal'

const CODE = 'k7mq2xpa'

describe('portal names', () => {
  it('accepts accents and single spaces, up to the limit', () => {
    expect(portalNameSchema.parse('  Taverna do Corvo ')).toBe('Taverna do Corvo')
    expect(portalNameSchema.safeParse('ç'.repeat(PORTAL_NAME_MAX)).success).toBe(true)
    expect(portalNameSchema.safeParse('a'.repeat(PORTAL_NAME_MAX + 1)).success).toBe(false)
    expect(portalNameSchema.safeParse('Taverna  do Corvo').success).toBe(false)
    expect(portalNameSchema.safeParse('  ').success).toBe(false)
  })

  it('creates with defaults', () => {
    expect(
      portalCreateSchema.parse({ name: 'One-shots', iconHue: 140, template: 'grupo' }),
    ).toEqual({
      name: 'One-shots',
      description: '',
      iconHue: 140,
      template: 'grupo',
      joinMode: 'invite',
    })
    expect(
      portalCreateSchema.safeParse({ name: 'x', iconHue: 360, template: 'grupo' }).success,
    ).toBe(false)
  })
})

describe('channel names', () => {
  it('allows words, digits, - and _', () => {
    for (const v of ['geral', 'Saguão', 'sessão-01', 'off_topic', 'Mesa do Mestre']) {
      expect(channelNameSchema.safeParse(v).success, v).toBe(true)
    }
    for (const v of ['', 'a#b', 'a  b', 'x'.repeat(41)]) {
      expect(channelNameSchema.safeParse(v).success, v).toBe(false)
    }
  })

  it('templates only use valid names', () => {
    for (const t of Object.values(PORTAL_TEMPLATES)) {
      for (const c of t.channels) expect(channelNameSchema.safeParse(c.name).success).toBe(true)
    }
  })
})

describe('invites', () => {
  it('reads codes, https links and deep links', () => {
    expect(parseInviteInput('K7MQ-2XPA')).toBe(CODE)
    expect(parseInviteInput(` ${formatInviteCode(CODE)} `)).toBe(CODE)
    expect(parseInviteInput(portalInviteUrl('https://share.example/', CODE))).toBe(CODE)
    expect(parseInviteInput(portalInviteDeepLink(CODE))).toBe(CODE)
    expect(parseInviteInput(`share-dev://invite/${CODE}`)).toBe(CODE)
  })

  it('refuses anything else', () => {
    for (const v of [
      '',
      'k7mq2xp',
      'k7mq2xp0',
      'share://join/k7mq2xp9tn',
      'https://x/r/k7mq2xpa',
    ]) {
      expect(parseInviteInput(v), v).toBeNull()
    }
  })

  it('has safe defaults and fixed options', () => {
    expect(inviteCreateSchema.parse({})).toEqual({ expiresInMinutes: 10080, maxUses: null })
    expect(inviteCreateSchema.safeParse({ expiresInMinutes: 5 }).success).toBe(false)
    expect(inviteCreateSchema.safeParse({ maxUses: 3 }).success).toBe(false)
  })
})

describe('creating channels', () => {
  it('are public unless asked (older apps do not send it)', () => {
    expect(channelCreateSchema.parse({ kind: 'voice', name: 'Saguão' })).toMatchObject({
      private: false,
      classIds: [],
      userIds: [],
    })
  })
})
