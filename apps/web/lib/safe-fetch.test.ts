import { describe, expect, it, vi } from 'vitest'
import {
  assertPublicUrl,
  isPublicAddress,
  readCapped,
  safeFetch,
  TooLargeError,
} from './safe-fetch'

describe('isPublicAddress', () => {
  it('accepts public addresses', () => {
    for (const ip of ['8.8.8.8', '142.250.79.14', '2800:3f0:4001:80f::200e', '2606:4700::1111']) {
      expect(isPublicAddress(ip), ip).toBe(true)
    }
  })

  it('rejects private, loopback, link-local and reserved IPv4', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false)
    }
  })

  it('rejects private IPv6, including IPv4 embedded in IPv6', () => {
    for (const ip of [
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:169.254.169.254',
      '64:ff9b::a9fe:a9fe',
      '::10.0.0.1',
    ]) {
      expect(isPublicAddress(ip), ip).toBe(false)
    }
  })

  it('accepts a public IPv4 embedded in IPv6', () => {
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true)
  })

  it('rejects things that are not addresses', () => {
    expect(isPublicAddress('localhost')).toBe(false)
    expect(isPublicAddress('')).toBe(false)
  })
})

describe('assertPublicUrl', () => {
  it('rejects other schemes, ports, credentials and private literals', async () => {
    for (const url of [
      'file:///etc/passwd',
      'ftp://example.com/',
      'http://example.com:8080/',
      'http://user:pass@example.com/',
      'http://127.0.0.1/',
      'http://[::1]/',
      'http://169.254.169.254/latest/meta-data',
      'http://localhost/',
      'http://printer.local/',
    ]) {
      await expect(assertPublicUrl(new URL(url)), url).rejects.toThrow()
    }
  })

  it('accepts a public IP literal without DNS', async () => {
    await expect(assertPublicUrl(new URL('https://8.8.8.8/'))).resolves.toBeUndefined()
  })
})

describe('readCapped', () => {
  const body = (text: string) => new Response(text)

  it('reads small bodies whole', async () => {
    const bytes = await readCapped(body('hello'), 100)
    expect(new TextDecoder().decode(bytes)).toBe('hello')
  })

  it('throws past the limit', async () => {
    await expect(readCapped(body('x'.repeat(200)), 100)).rejects.toBeInstanceOf(TooLargeError)
  })

  it('truncates instead of throwing when looking for a marker', async () => {
    const bytes = await readCapped(body('x'.repeat(200)), 100, '</head>')
    expect(bytes.byteLength).toBe(100)
  })
})

describe('safeFetch redirects', () => {
  const redirect = (location: string) => new Response(null, { status: 302, headers: { location } })

  it('re-checks every hop and refuses a redirect to a private address', async () => {
    const fetchMock = vi.fn(async () => redirect('http://127.0.0.1/admin'))
    vi.stubGlobal('fetch', fetchMock)
    try {
      await expect(safeFetch('https://8.8.8.8/', { accept: '*/*' })).rejects.toThrow(
        'private address',
      )
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('follows public redirects up to the limit', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://8.8.4.4/next'))
      .mockResolvedValueOnce(new Response('ok'))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const { response, url } = await safeFetch('https://8.8.8.8/', { accept: '*/*' })
      expect(await response.text()).toBe('ok')
      expect(url.href).toBe('https://8.8.4.4/next')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('stops after too many redirects', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => redirect('https://8.8.8.8/again')),
    )
    try {
      await expect(
        safeFetch('https://8.8.8.8/', { accept: '*/*', maxRedirects: 2 }),
      ).rejects.toThrow('too many redirects')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
