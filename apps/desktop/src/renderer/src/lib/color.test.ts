import { describe, expect, it } from 'vitest'
import { hexToRgb, hsvToRgb, normalizeHex, rgbToHex, rgbToHsv } from './color'

describe('hex and RGB', () => {
  it('converts both ways', () => {
    expect(hexToRgb('#E0A43A')).toEqual({ r: 224, g: 164, b: 58 })
    expect(rgbToHex({ r: 224, g: 164, b: 58 })).toBe('#e0a43a')
  })

  it('accepts short and bare hex, refuses the rest', () => {
    expect(normalizeHex('f80')).toBe('#ff8800')
    expect(normalizeHex('#ABCDEF')).toBe('#abcdef')
    expect(hexToRgb('#12345')).toBeNull()
    expect(hexToRgb('red')).toBeNull()
  })

  it('clamps channels to 0–255', () => {
    expect(rgbToHex({ r: 300, g: -4, b: 127.6 })).toBe('#ff0080')
  })
})

describe('HSV', () => {
  it('gives the usual colors', () => {
    expect(hsvToRgb({ h: 0, s: 1, v: 1 })).toEqual({ r: 255, g: 0, b: 0 })
    expect(hsvToRgb({ h: 120, s: 1, v: 1 })).toEqual({ r: 0, g: 255, b: 0 })
    expect(hsvToRgb({ h: 240, s: 1, v: 0.5 })).toEqual({ r: 0, g: 0, b: 128 })
    expect(hsvToRgb({ h: 200, s: 0, v: 1 })).toEqual({ r: 255, g: 255, b: 255 })
    expect(hsvToRgb({ h: 200, s: 1, v: 0 })).toEqual({ r: 0, g: 0, b: 0 })
  })

  it('reads hue, saturation and brightness back from RGB', () => {
    expect(rgbToHsv({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 1, v: 1 })
    expect(rgbToHsv({ r: 0, g: 0, b: 128 })).toEqual({ h: 240, s: 1, v: 128 / 255 })
    expect(rgbToHsv({ r: 128, g: 128, b: 128 })).toEqual({ h: 0, s: 0, v: 128 / 255 })
  })

  it('round-trips every hex it is given', () => {
    for (const hex of ['#e0a43a', '#123456', '#ff00aa', '#010203', '#fefefe']) {
      expect(rgbToHex(hsvToRgb(rgbToHsv(hexToRgb(hex)!)))).toBe(hex)
    }
  })
})
