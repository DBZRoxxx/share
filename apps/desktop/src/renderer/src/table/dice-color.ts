/** The colors of the 3D dice: each person's own, at each mesa. */

export const DEFAULT_DICE_COLOR = '#e0a43a'

/** Colors offered besides the usual one (plus any color). */
export const DICE_COLORS = [
  '#b3261e',
  '#d4537e',
  '#7b3fb5',
  '#3d4fc4',
  '#2b87b8',
  '#1f8a70',
  '#4c8c3a',
  '#c96f3b',
  '#f1ead9',
  '#8a8f98',
  '#1c1a22',
]

const DARK = '#1a120a'
const LIGHT = '#ffffff'

/** Relative luminance of `#rrggbb` (WCAG). */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

/** The numbers on dice of a color: dark or light, whichever reads better. */
export const diceInk = (color: string): string =>
  contrast(color, DARK) >= contrast(color, LIGHT) ? DARK : LIGHT
