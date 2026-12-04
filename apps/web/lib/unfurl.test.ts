import { describe, expect, it } from 'vitest'
import { declaredCharset, decodeEntities, parseMeta } from './unfurl'

const base = new URL('https://www.example.com/news/article?id=1')

describe('decodeEntities', () => {
  it('decodes named, numeric and accented references', () => {
    expect(decodeEntities('Tom &amp; Jerry &#8212; &#x2764; &quot;oi&quot;')).toBe(
      'Tom & Jerry — ❤ "oi"',
    )
    expect(decodeEntities('S&atilde;o Jo&atilde;o, cora&ccedil;&atilde;o, &Eacute;')).toBe(
      'São João, coração, É',
    )
    expect(decodeEntities('&unknown; &#0;')).toBe('&unknown; &#0;')
  })
})

describe('declaredCharset', () => {
  it('reads <meta charset> and http-equiv', () => {
    expect(declaredCharset('<meta charset="iso-8859-1">')).toBe('iso-8859-1')
    expect(
      declaredCharset('<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'),
    ).toBe('windows-1252')
    expect(declaredCharset('<meta name="x" content="y">')).toBeUndefined()
  })
})

describe('parseMeta', () => {
  it('reads Open Graph tags, in any attribute order and quoting', () => {
    const html = `<head>
      <meta property="og:title" content="Título &amp; mais">
      <meta content='Uma descrição' property='og:description' />
      <meta property=og:site_name content=Exemplo>
      <meta property="og:image" content="/img/cover.jpg">
      <meta property="og:image:width" content="1200">
      <meta name="theme-color" content="#ff0044">
      <title>Ignored</title></head>`
    expect(parseMeta(html, base)).toEqual({
      title: 'Título & mais',
      description: 'Uma descrição',
      siteName: 'Exemplo',
      image: 'https://www.example.com/img/cover.jpg',
      themeColor: '#ff0044',
      large: true,
    })
  })

  it('falls back to twitter tags, <title> and the host name', () => {
    const html = `<title>
        Página   simples
      </title>
      <meta name="twitter:card" content="summary_large_image">
      <meta name="twitter:image" content="https://cdn.example.com/a.png">
      <meta name="description" content="Descrição">`
    expect(parseMeta(html, base)).toEqual({
      title: 'Página simples',
      description: 'Descrição',
      siteName: 'example.com',
      image: 'https://cdn.example.com/a.png',
      themeColor: undefined,
      large: true,
    })
  })

  it('keeps the first value of repeated tags and drops non-http images', () => {
    const html = `<meta property="og:title" content="First">
      <meta property="og:title" content="Second">
      <meta property="og:image" content="data:image/png;base64,AAAA">`
    const meta = parseMeta(html, base)
    expect(meta?.title).toBe('First')
    expect(meta?.image).toBeUndefined()
    expect(meta?.large).toBe(false)
  })

  it('shows small images unless the page says they are large', () => {
    const meta = parseMeta(
      '<meta property="og:title" content="X"><meta property="og:image" content="https://a.com/i.png">',
      base,
    )
    expect(meta?.large).toBe(false)
  })

  it('ignores an invalid theme color', () => {
    const meta = parseMeta(
      '<title>X</title><meta name="theme-color" content="red;background:url(x)">',
      base,
    )
    expect(meta?.themeColor).toBeUndefined()
  })

  it('is null without a title or an image', () => {
    expect(parseMeta('<meta name="description" content="só isso">', base)).toBeNull()
    expect(parseMeta('<title>   </title>', base)).toBeNull()
  })

  it('caps long titles', () => {
    const meta = parseMeta(`<title>${'a'.repeat(1000)}</title>`, base)
    expect(meta!.title!.length).toBeLessThanOrEqual(300)
    expect(meta!.title!.endsWith('…')).toBe(true)
  })
})
