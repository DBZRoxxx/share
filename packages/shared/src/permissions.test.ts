import { describe, expect, it } from 'vitest'
import {
  ALL_PERMISSIONS,
  CHANNEL_PERMISSIONS,
  DEFAULT_EVERYONE,
  P,
  PERMISSION_INFO,
  basePermissions,
  canBan,
  canGrant,
  canKick,
  canManageClass,
  canOverrideMember,
  channelPermissions,
  hoistGroup,
  isOpenChannel,
  isPrivateChannel,
  nameColor,
  overrideSchema,
  rankOf,
  sortClasses,
  validClassReorder,
  type ChannelOverride,
  type PortalClass,
} from './permissions'

const PORTAL = 'p0000000-0000-0000-0000-000000000000'
const cls = (id: string, position: number, extra: Partial<PortalClass> = {}): PortalClass => ({
  id,
  name: id,
  color: null,
  position,
  permissions: 0,
  hoist: false,
  isDefault: false,
  ...extra,
})
const everyone = cls(PORTAL, 0, { isDefault: true, name: '@todos', permissions: DEFAULT_EVERYONE })
const admin = cls('admin', 0, { permissions: P.ADMINISTRATOR, color: '#ff0000', hoist: true })
const mestre = cls('mestre', 1, { color: '#00ff00', hoist: true, permissions: P.MANAGE_CLASSES })
const jogador = cls('jogador', 2, { color: '#0000ff' })
const classes = [everyone, admin, mestre, jogador]

describe('constants', () => {
  it('pins the default @todos bits used by the SQL migration', () => {
    expect(DEFAULT_EVERYONE).toBe(130816)
    expect(P.CREATE_INVITES).toBe(16)
    expect(P.ADMINISTRATOR).toBe(1)
  })

  it('describes every bit once', () => {
    const bits = PERMISSION_INFO.map((p) => p.bit)
    expect(new Set(bits).size).toBe(bits.length)
    expect(bits.reduce((a, b) => a | b, 0)).toBe(ALL_PERMISSIONS)
    for (const info of PERMISSION_INFO) {
      expect(!!info.kinds).toBe((info.bit & CHANNEL_PERMISSIONS) !== 0)
    }
  })
})

describe('basePermissions', () => {
  it('gives the owner everything', () => {
    expect(basePermissions({ owner: true, everyone: 0, memberClasses: [] })).toBe(ALL_PERMISSIONS)
  })

  it('adds the Classes to @todos', () => {
    const p = basePermissions({ owner: false, everyone: P.VIEW_CHANNELS, memberClasses: [mestre] })
    expect(p).toBe(P.VIEW_CHANNELS | P.MANAGE_CLASSES)
  })

  it('turns Administrador into everything', () => {
    expect(basePermissions({ owner: false, everyone: 0, memberClasses: [admin] })).toBe(
      ALL_PERMISSIONS,
    )
  })
})

describe('channelPermissions', () => {
  const base = DEFAULT_EVERYONE
  const view = (
    memberClassIds: string[],
    overrides: { classId: string; allow: number; deny: number }[],
  ) => channelPermissions(base, { defaultClassId: PORTAL, memberClassIds, overrides })

  it('keeps the base without overrides', () => {
    expect(view([], [])).toBe(base)
  })

  it('hides a private channel from @todos but shows it to an allowed Class', () => {
    const overrides = [
      { classId: PORTAL, allow: 0, deny: P.VIEW_CHANNELS },
      { classId: 'mestre', allow: P.VIEW_CHANNELS, deny: 0 },
    ]
    expect(view([], overrides) & CHANNEL_PERMISSIONS).toBe(0)
    expect(view(['mestre'], overrides) & P.VIEW_CHANNELS).toBe(P.VIEW_CHANNELS)
  })

  it('lets allow win over deny between Classes', () => {
    const overrides = [
      { classId: 'mestre', allow: P.SEND_MESSAGES, deny: 0 },
      { classId: 'jogador', allow: 0, deny: P.SEND_MESSAGES },
    ]
    expect(view(['mestre', 'jogador'], overrides) & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES)
    expect(view(['jogador'], overrides) & P.SEND_MESSAGES).toBe(0)
  })

  it("applies the member's own override last, over their Classes'", () => {
    const own = (memberClassIds: string[], o: { allow: number; deny: number }) =>
      channelPermissions(DEFAULT_EVERYONE, {
        defaultClassId: PORTAL,
        memberClassIds,
        overrides: [
          { classId: PORTAL, allow: 0, deny: P.VIEW_CHANNELS },
          { classId: 'mestre', allow: P.VIEW_CHANNELS, deny: 0 },
        ],
        own: o,
      })
    expect(own([], { allow: P.VIEW_CHANNELS, deny: 0 }) & P.CONNECT).toBe(P.CONNECT)
    expect(own(['mestre'], { allow: 0, deny: P.VIEW_CHANNELS }) & CHANNEL_PERMISSIONS).toBe(0)
    expect(own(['mestre'], { allow: 0, deny: P.SPEAK }) & (P.CONNECT | P.SPEAK)).toBe(P.CONNECT)
  })

  it('ignores overrides of Classes the member does not have', () => {
    const overrides = [{ classId: 'mestre', allow: 0, deny: P.SEND_MESSAGES }]
    expect(view(['jogador'], overrides) & P.SEND_MESSAGES).toBe(P.SEND_MESSAGES)
  })

  it('applies the implications', () => {
    const noSend = view([], [{ classId: PORTAL, allow: 0, deny: P.SEND_MESSAGES }])
    expect(noSend & (P.ATTACH_FILES | P.MENTION_HERE)).toBe(0)
    const noConnect = view([], [{ classId: PORTAL, allow: 0, deny: P.CONNECT }])
    expect(noConnect & P.SPEAK).toBe(0)
  })

  it('lets Administrador through every override', () => {
    const p = channelPermissions(ALL_PERMISSIONS, {
      defaultClassId: PORTAL,
      memberClassIds: [],
      overrides: [{ classId: PORTAL, allow: 0, deny: CHANNEL_PERMISSIONS }],
    })
    expect(p).toBe(ALL_PERMISSIONS)
  })
})

describe('isOpenChannel', () => {
  const open = (everyone: number, classes: ChannelOverride[]) =>
    isOpenChannel(everyone, PORTAL, { classes, members: [] })

  it('is open when @todos sees it and nobody is denied', () => {
    expect(open(DEFAULT_EVERYONE, [])).toBe(true)
    expect(open(DEFAULT_EVERYONE, [{ classId: PORTAL, allow: 0, deny: P.SEND_MESSAGES }])).toBe(
      true,
    )
  })

  it('is closed when @todos cannot see it or a Class is denied', () => {
    expect(open(DEFAULT_EVERYONE, [{ classId: PORTAL, allow: 0, deny: P.VIEW_CHANNELS }])).toBe(
      false,
    )
    expect(open(DEFAULT_EVERYONE, [{ classId: 'jogador', allow: 0, deny: P.VIEW_CHANNELS }])).toBe(
      false,
    )
    expect(open(0, [])).toBe(false)
  })
})

describe('private channels', () => {
  const hidden = [{ classId: PORTAL, allow: 0, deny: P.VIEW_CHANNELS }]
  it('are those @todos cannot see', () => {
    expect(isPrivateChannel(DEFAULT_EVERYONE, PORTAL, { classes: [] })).toBe(false)
    expect(isPrivateChannel(DEFAULT_EVERYONE, PORTAL, { classes: hidden })).toBe(true)
    expect(isPrivateChannel(0, PORTAL, { classes: [] })).toBe(true)
  })

  it('one member kept out closes the channel without making it private', () => {
    const overrides = {
      classes: [],
      members: [{ userId: 'u', allow: 0, deny: P.VIEW_CHANNELS }],
    }
    expect(isOpenChannel(DEFAULT_EVERYONE, PORTAL, overrides)).toBe(false)
    expect(isPrivateChannel(DEFAULT_EVERYONE, PORTAL, overrides)).toBe(false)
  })
})

describe('hierarchy', () => {
  it('bans with its own permission, only below the top Class', () => {
    const actor = { userId: 'a', owner: false, permissions: P.BAN_MEMBERS, rank: 1 }
    expect(canBan(actor, { userId: 'b', owner: false, rank: 2 })).toBe(true)
    expect(canBan(actor, { userId: 'b', owner: false, rank: 1 })).toBe(false)
    expect(canBan(actor, { userId: 'b', owner: true, rank: -1 })).toBe(false)
    expect(
      canBan({ ...actor, permissions: P.KICK_MEMBERS }, { userId: 'b', owner: false, rank: 2 }),
    ).toBe(false)
  })

  it('sets the permissions of oneself and of those below', () => {
    const actor = { userId: 'a', owner: false, permissions: P.MANAGE_CHANNELS, rank: 1 }
    expect(canOverrideMember(actor, { userId: 'a', owner: false, rank: 1 })).toBe(true)
    expect(canOverrideMember(actor, { userId: 'b', owner: false, rank: 2 })).toBe(true)
    expect(canOverrideMember(actor, { userId: 'b', owner: false, rank: 0 })).toBe(false)
  })

  it('ranks by the top Class', () => {
    expect(rankOf(true, [], classes)).toBe(-1)
    expect(rankOf(false, ['jogador', 'mestre'], classes)).toBe(1)
    expect(rankOf(false, [PORTAL], classes)).toBe(Infinity)
  })

  it('manages only Classes below the top one', () => {
    const actor = { owner: false, permissions: P.MANAGE_CLASSES, rank: 1 }
    expect(canManageClass(actor, jogador)).toBe(true)
    expect(canManageClass(actor, mestre)).toBe(false)
    expect(canManageClass(actor, admin)).toBe(false)
    expect(canManageClass(actor, everyone)).toBe(true)
    expect(canManageClass({ ...actor, permissions: 0 }, jogador)).toBe(false)
    expect(canManageClass({ owner: true, permissions: ALL_PERMISSIONS, rank: -1 }, admin)).toBe(
      true,
    )
  })

  it('grants only what the actor has', () => {
    expect(canGrant(P.MANAGE_CLASSES | P.VIEW_CHANNELS, 0, P.VIEW_CHANNELS)).toBe(true)
    expect(canGrant(P.MANAGE_CLASSES, 0, P.ADMINISTRATOR)).toBe(false)
    expect(canGrant(P.MANAGE_CLASSES, P.ADMINISTRATOR, 0)).toBe(false)
    expect(canGrant(P.MANAGE_CLASSES, P.ADMINISTRATOR, P.ADMINISTRATOR)).toBe(true)
  })

  it('kicks only below the top Class', () => {
    const actor = { userId: 'a', owner: false, permissions: P.KICK_MEMBERS, rank: 1 }
    expect(canKick(actor, { userId: 'b', owner: false, rank: 2 })).toBe(true)
    expect(canKick(actor, { userId: 'b', owner: false, rank: Infinity })).toBe(true)
    expect(canKick(actor, { userId: 'b', owner: false, rank: 1 })).toBe(false)
    expect(canKick(actor, { userId: 'b', owner: true, rank: -1 })).toBe(false)
    expect(canKick(actor, { userId: 'a', owner: false, rank: 2 })).toBe(false)
    expect(canKick({ ...actor, permissions: 0 }, { userId: 'b', owner: false, rank: 2 })).toBe(
      false,
    )
  })

  it('reorders only below the top Class', () => {
    const list = [admin, mestre, jogador]
    const actor = { owner: false, rank: 1 }
    expect(validClassReorder(list, ['admin', 'mestre', 'jogador'], actor)).toBe(true)
    expect(validClassReorder(list, ['admin', 'jogador', 'mestre'], actor)).toBe(false)
    expect(validClassReorder(list, ['mestre', 'admin', 'jogador'], actor)).toBe(false)
    expect(validClassReorder(list, ['admin', 'jogador', 'mestre'], { owner: true, rank: -1 })).toBe(
      true,
    )
    expect(validClassReorder(list, ['admin', 'mestre'], { owner: true, rank: -1 })).toBe(false)
    expect(
      validClassReorder([...list, cls('x', 3)], ['admin', 'mestre', 'x', 'jogador'], actor),
    ).toBe(true)
  })
})

describe('display', () => {
  it('sorts @todos last', () => {
    expect(sortClasses([everyone, jogador, admin, mestre]).map((c) => c.id)).toEqual([
      'admin',
      'mestre',
      'jogador',
      PORTAL,
    ])
  })

  it('colors and groups by the top Class', () => {
    expect(nameColor(['jogador', 'mestre'], classes)).toBe('#00ff00')
    expect(nameColor([], classes)).toBe(null)
    expect(hoistGroup(['jogador'], classes)).toBe(null)
    expect(hoistGroup(['jogador', 'mestre', 'admin'], classes)?.id).toBe('admin')
  })
})

describe('overrideSchema', () => {
  it('refuses allow and deny of the same bit and non-channel bits', () => {
    expect(overrideSchema.safeParse({ allow: P.VIEW_CHANNELS, deny: 0 }).success).toBe(true)
    expect(
      overrideSchema.safeParse({ allow: P.VIEW_CHANNELS, deny: P.VIEW_CHANNELS }).success,
    ).toBe(false)
    expect(overrideSchema.safeParse({ allow: P.MANAGE_PORTAL, deny: 0 }).success).toBe(false)
  })
})
