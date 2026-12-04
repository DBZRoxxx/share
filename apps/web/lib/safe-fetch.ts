import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'

/**
 * Fetching URLs that users typed (link previews). Only public http(s) hosts on
 * default ports are reached: every hop of a redirect is checked again, so a
 * link can't point the server at localhost, the cloud metadata service or a
 * private network.
 *
 * The address is checked before the request, not pinned for it, so a host
 * that changes its DNS answer in between could still slip through; on Vercel
 * functions that only reaches the function's own sandbox.
 */

const blocked = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, broadcast
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4')
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b:1::', 48], // local-use NAT64
  ['100::', 64], // discard
  ['2001:db8::', 32], // documentation
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // old site-local
  ['ff00::', 8], // multicast
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6')
}

/** The 8 groups of an IPv6 address, or null when it can't be read. */
function ipv6Groups(ip: string): number[] | null {
  let text = ip.toLowerCase().split('%')[0]!
  // A trailing dotted IPv4 part (::ffff:1.2.3.4) becomes two groups.
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text)
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number) as [number, number, number, number]
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0
  const parts = [...head, ...Array<string>(Math.max(fill, 0)).fill('0'), ...tail]
  if (parts.length !== 8) return null
  const groups = parts.map((p) => (/^[0-9a-f]{1,4}$/.test(p) ? parseInt(p, 16) : NaN))
  return groups.some(Number.isNaN) ? null : groups
}

/** The IPv4 address embedded in an IPv4-mapped, -compatible or NAT64 IPv6 address. */
function embeddedIpv4(groups: number[]): string | null {
  const low = `${groups[6]! >> 8}.${groups[6]! & 255}.${groups[7]! >> 8}.${groups[7]! & 255}`
  const zeros = (n: number) => groups.slice(0, n).every((g) => g === 0)
  if (zeros(5) && groups[5] === 0xffff) return low // ::ffff:a.b.c.d
  if (zeros(6)) return low // ::a.b.c.d (deprecated)
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
    return low // 64:ff9b::a.b.c.d
  }
  return null
}

/** Whether an IP address is on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip)
  if (family === 4) return !blocked.check(ip, 'ipv4')
  if (family !== 6) return false
  const groups = ipv6Groups(ip)
  if (!groups) return false
  const v4 = embeddedIpv4(groups)
  if (v4) return !blocked.check(v4, 'ipv4')
  return !blocked.check(ip, 'ipv6')
}

export class UnsafeUrlError extends Error {}

/** Throws unless the URL is http(s) on a default port and its host resolves only to public addresses. */
export async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUrlError('only http(s)')
  }
  if (url.username || url.password) throw new UnsafeUrlError('credentials in URL')
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new UnsafeUrlError('non-default port')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new UnsafeUrlError('private address')
    return
  }
  if (!host.includes('.') || /\.(local|localhost|internal|home|lan)$/i.test(host)) {
    throw new UnsafeUrlError('local host name')
  }
  const addresses = await lookup(host, { all: true, verbatim: true }).catch(() => [])
  if (!addresses.length) throw new UnsafeUrlError('host not found')
  if (addresses.some((a) => !isPublicAddress(a.address))) {
    throw new UnsafeUrlError('private address')
  }
}

export const PREVIEW_USER_AGENT = 'Mozilla/5.0 (compatible; SharePreview/1.0; link preview)'

/**
 * GET a user-supplied URL, following at most `maxRedirects` redirects, each
 * checked with `assertPublicUrl`. Returns the final response and its URL.
 */
export async function safeFetch(
  input: string,
  {
    accept,
    timeoutMs = 5000,
    maxRedirects = 3,
  }: { accept: string; timeoutMs?: number; maxRedirects?: number },
): Promise<{ response: Response; url: URL }> {
  const signal = AbortSignal.timeout(timeoutMs)
  let url = new URL(input)
  for (let hop = 0; ; hop++) {
    await assertPublicUrl(url)
    const response = await fetch(url, {
      redirect: 'manual',
      signal,
      headers: {
        Accept: accept,
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        'User-Agent': PREVIEW_USER_AGENT,
      },
    })
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined)
      if (hop >= maxRedirects) throw new UnsafeUrlError('too many redirects')
      url = new URL(location, url)
      continue
    }
    return { response, url }
  }
}

export class TooLargeError extends Error {}

/**
 * Reads a body up to `maxBytes`. With `stopAt`, stops early once that text
 * (ASCII, case-insensitive) has been read, e.g. `</head>`; otherwise a body
 * over the limit throws `TooLargeError`.
 */
export async function readCapped(
  response: Response,
  maxBytes: number,
  stopAt?: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(response.headers.get('content-length'))
  if (!stopAt && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new TooLargeError(`body over ${maxBytes} bytes`)
  }
  const reader = response.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  let tail = ''
  const needle = stopAt?.toLowerCase()
  const latin1 = new TextDecoder('latin1')
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.byteLength > maxBytes) {
        if (!stopAt) throw new TooLargeError(`body over ${maxBytes} bytes`)
        chunks.push(value.subarray(0, maxBytes - size))
        size = maxBytes
        break
      }
      chunks.push(value)
      size += value.byteLength
      if (needle) {
        const text = tail + latin1.decode(value).toLowerCase()
        if (text.includes(needle)) break
        tail = text.slice(-needle.length)
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  const out = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}
