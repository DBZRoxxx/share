import { describe, expect, it } from 'vitest'
import {
  NICKNAME_MAX,
  nicknameSchema,
  parseParticipantMeta,
  profileUpdateSchema,
  suggestNickname,
} from './profile'

describe('nicknameSchema', () => {
  it('accepts accents, spaces between words and _ . -', () => {
    for (const v of ['Bruna_Ladina', 'Tavo o Bardo', 'João.Mestre', 'Ñandú-3', 'Mira dos Mapas']) {
      expect(nicknameSchema.safeParse(v).success, v).toBe(true)
    }
  })

  it('trims the ends', () => {
    expect(nicknameSchema.parse('  Kai  ')).toBe('Kai')
  })

  it('rejects empty, double spaces and symbols', () => {
    for (const v of ['', '   ', 'Tavo  o Bardo', 'kai!', 'a/b', '<script>']) {
      expect(nicknameSchema.safeParse(v).success, v).toBe(false)
    }
  })

  it(`allows exactly ${NICKNAME_MAX} characters, counting accented letters once`, () => {
    expect(nicknameSchema.safeParse('á'.repeat(NICKNAME_MAX)).success).toBe(true)
    expect(nicknameSchema.safeParse('a'.repeat(NICKNAME_MAX + 1)).success).toBe(false)
  })
})

describe('suggestNickname', () => {
  it('cleans provider names into valid nicknames', () => {
    expect(suggestNickname('  Bruna 🎲 Ladina!! ')).toBe('Bruna Ladina')
    expect(suggestNickname('')).toBe('Aventureiro')
    expect(suggestNickname(null)).toBe('Aventureiro')
    expect(nicknameSchema.safeParse(suggestNickname('x'.repeat(80), '4821')).success).toBe(true)
    expect(Array.from(suggestNickname('x'.repeat(80), '4821'))).toHaveLength(NICKNAME_MAX)
  })
})

describe('profileUpdateSchema', () => {
  it('validates partial updates', () => {
    expect(profileUpdateSchema.safeParse({ status: 'ocupado' }).success).toBe(true)
    expect(profileUpdateSchema.safeParse({ status: 'ausente' }).success).toBe(false)
    expect(profileUpdateSchema.safeParse({ bio: 'x'.repeat(191) }).success).toBe(false)
  })
})

describe('parseParticipantMeta', () => {
  it('reads account metadata', () => {
    const meta = JSON.stringify({
      userId: 'u1',
      avatarUrl: 'https://x.test/a.webp',
      status: 'ocupado',
    })
    expect(parseParticipantMeta(meta)).toEqual({
      userId: 'u1',
      avatarUrl: 'https://x.test/a.webp',
      status: 'ocupado',
    })
  })

  it('ignores missing, broken or unsafe metadata', () => {
    expect(parseParticipantMeta(undefined)).toBeNull()
    expect(parseParticipantMeta('not json')).toBeNull()
    expect(parseParticipantMeta('{"avatarUrl":"https://x"}')).toBeNull()
    expect(
      parseParticipantMeta('{"userId":"u","avatarUrl":"javascript:alert(1)"}')?.avatarUrl,
    ).toBeNull()
  })
})
