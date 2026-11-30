import { describe, expect, it } from 'vitest'
import { isAllowedAvatarUrl } from './avatar'

describe('isAllowedAvatarUrl', () => {
  it('accepts our Blob store and provider photos', () => {
    expect(
      isAllowedAvatarUrl('https://abc123.public.blob.vercel-storage.com/avatars/u/1.webp'),
    ).toBe(true)
    expect(isAllowedAvatarUrl('https://cdn.discordapp.com/avatars/1/a.png?size=256')).toBe(true)
    expect(isAllowedAvatarUrl('https://lh3.googleusercontent.com/a/xyz=s96-c')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(isAllowedAvatarUrl('http://cdn.discordapp.com/avatars/1/a.png')).toBe(false)
    expect(isAllowedAvatarUrl('https://evil.example/a.png')).toBe(false)
    expect(isAllowedAvatarUrl('https://cdn.discordapp.com.evil.example/a.png')).toBe(false)
    expect(isAllowedAvatarUrl('javascript:alert(1)')).toBe(false)
  })
})
