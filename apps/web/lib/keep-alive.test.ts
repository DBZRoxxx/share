import { beforeEach, describe, expect, it, vi } from 'vitest'

const after = vi.hoisted(() => vi.fn())
vi.mock('next/server', () => ({ after }))

import { keepAlive } from './keep-alive'

describe('keepAlive', () => {
  beforeEach(() => {
    after.mockReset()
  })

  it('holds the request open for the work', async () => {
    await expect(keepAlive(Promise.resolve(7))).resolves.toBe(7)
    expect(after).toHaveBeenCalledOnce()
  })

  it('still runs outside a request', async () => {
    after.mockImplementation(() => {
      throw new Error('outside a request scope')
    })
    await expect(keepAlive(Promise.resolve(7))).resolves.toBe(7)
  })
})
