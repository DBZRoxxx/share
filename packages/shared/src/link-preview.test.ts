import { describe, expect, it } from 'vitest'
import { firstPreviewUrl, linkPreviewSchema } from './link-preview'

describe('firstPreviewUrl', () => {
  it('is null without links', () => {
    expect(firstPreviewUrl('oi pessoal')).toBeNull()
    expect(firstPreviewUrl('')).toBeNull()
    expect(firstPreviewUrl(undefined)).toBeNull()
    expect(firstPreviewUrl('ftp://example.com/file')).toBeNull()
  })

  it('finds the first link, without trailing punctuation', () => {
    expect(firstPreviewUrl('olha isso: https://youtu.be/dQw4w9WgXcQ.')).toBe(
      'https://youtu.be/dQw4w9WgXcQ',
    )
    expect(firstPreviewUrl('(veja https://example.com/a?b=1) e http://other.com')).toBe(
      'https://example.com/a?b=1',
    )
  })

  it('is stable across calls (no shared regex state)', () => {
    const text = 'https://example.com'
    expect(firstPreviewUrl(text)).toBe(text)
    expect(firstPreviewUrl(text)).toBe(text)
  })
})

describe('linkPreviewSchema', () => {
  it('accepts a minimal preview and rejects a bad image id', () => {
    expect(linkPreviewSchema.safeParse({ url: 'https://a.com', large: false }).success).toBe(true)
    expect(
      linkPreviewSchema.safeParse({ url: 'https://a.com', large: false, imageId: '../x' }).success,
    ).toBe(false)
  })
})
