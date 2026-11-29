import { describe, expect, it } from 'vitest'
import { foundryAddress, parseFoundryUrl } from './foundry'

const ok = (input: string) => {
  const r = parseFoundryUrl(input)
  if ('error' in r) throw new Error(r.error)
  return r
}

describe('parseFoundryUrl', () => {
  it('accepts a Radmin/Hamachi address without a scheme', () => {
    expect(ok('26.14.2.9:30000')).toEqual({
      url: 'http://26.14.2.9:30000',
      host: 'server',
      label: '26.14.2.9:30000',
      warning: null,
    })
  })

  it('drops Foundry page paths and fragments', () => {
    expect(ok('https://vtt.exemplo.com/join').url).toBe('https://vtt.exemplo.com')
    expect(ok('https://vtt.exemplo.com/game#x').url).toBe('https://vtt.exemplo.com')
    expect(ok('https://exemplo.com/foundry/join').url).toBe('https://exemplo.com/foundry')
  })

  it('keeps tunnels and route prefixes', () => {
    expect(ok('https://abc-def.trycloudflare.com').url).toBe('https://abc-def.trycloudflare.com')
    expect(ok('https://exemplo.com/foundry/').url).toBe('https://exemplo.com/foundry')
  })

  it('recognises The Forge and keeps its paths (invitation links)', () => {
    const game = ok('https://minha-mesa.forge-vtt.com/game')
    expect(game.host).toBe('forge')
    expect(game.url).toBe('https://minha-mesa.forge-vtt.com/game')
    expect(ok('https://forge-vtt.com/invite/abc/def').host).toBe('forge')
    expect(ok('https://forge-vtt.com.evil.example').host).toBe('server')
  })

  it('warns about addresses only the Mestre can reach', () => {
    expect(ok('localhost:30000').warning).toMatch(/só funciona no seu computador/)
    expect(ok('http://127.0.0.1:30000').warning).toMatch(/só funciona/)
    expect(ok('192.168.0.10:30000').warning).toMatch(/rede local/)
    expect(ok('172.20.1.2:30000').warning).toMatch(/rede local/)
    expect(ok('25.1.2.3:30000').warning).toBeNull()
  })

  it('refuses what is not a plain web address', () => {
    for (const bad of [
      '',
      'javascript:alert(1)',
      'file:///C:/x',
      'ftp://x.com',
      'http://user:pw@x.com',
      'http://',
      'x'.repeat(600),
    ]) {
      expect('error' in parseFoundryUrl(bad), bad).toBe(true)
    }
  })

  it('foundryAddress reads a stored url', () => {
    expect(foundryAddress(null)).toBeNull()
    expect(foundryAddress('http://26.14.2.9:30000')?.label).toBe('26.14.2.9:30000')
  })
})
