import { STREAM_PREVIEW_MAX_BYTES } from '@share/shared/portal'
import { describe, expect, it } from 'vitest'
import { previewProblem } from './stream-preview'

describe('previewProblem', () => {
  it('accepts a small WebP or JPEG', () => {
    expect(previewProblem('image/webp', 30_000)).toBeNull()
    expect(previewProblem('image/jpeg', STREAM_PREVIEW_MAX_BYTES)).toBeNull()
  })

  it('refuses other types', () => {
    expect(previewProblem('image/png', 30_000)?.status).toBe(415)
    expect(previewProblem('', 30_000)?.status).toBe(415)
  })

  it('refuses empty and oversized frames', () => {
    expect(previewProblem('image/webp', 0)?.status).toBe(413)
    expect(previewProblem('image/webp', STREAM_PREVIEW_MAX_BYTES + 1)?.status).toBe(413)
  })
})
