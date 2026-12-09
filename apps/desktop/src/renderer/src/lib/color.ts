/**
 * Color conversions for the color picker: hex ⇄ RGB for its fields, and HSV
 * (hue, saturation, brightness) for its draggable gradient.
 */

export interface Rgb {
  r: number
  g: number
  b: number
}

/** Hue in degrees (0–360); saturation and brightness from 0 to 1. */
export interface Hsv {
  h: number
  s: number
  v: number
}

export const clampByte = (n: number) => Math.min(255, Math.max(0, Math.round(n || 0)))
export const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

export function rgbToHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((n) => clampByte(n).toString(16).padStart(2, '0')).join('')}`
}

/** `#rrggbb` or `rrggbb` (also the short `#rgb`) to RGB; `null` when it is not a color. */
export function hexToRgb(hex: string): Rgb | null {
  let h = hex.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(h)) h = [...h].map((c) => c + c).join('')
  if (!/^[0-9a-f]{6}$/i.test(h)) return null
  const n = parseInt(h, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

/** `#rrggbb`, lowercase, when it is a color; `null` otherwise. */
export function normalizeHex(hex: string): string | null {
  const rgb = hexToRgb(hex)
  return rgb ? rgbToHex(rgb) : null
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return { r: clampByte(f(5)), g: clampByte(f(3)), b: clampByte(f(1)) }
}

/** RGB to HSV; grays (no hue) get hue 0. */
export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const [R, G, B] = [r / 255, g / 255, b / 255]
  const max = Math.max(R, G, B)
  const d = max - Math.min(R, G, B)
  let h = 0
  if (d > 0) {
    if (max === R) h = ((G - B) / d) % 6
    else if (max === G) h = (B - R) / d + 2
    else h = (R - G) / d + 4
    h = (h * 60 + 360) % 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}
