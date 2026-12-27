/**
 * Where the user left the corner watch party: 0–1 along the space the card can
 * move in, so it stays on screen (and at its edge) whatever the window's size.
 */
export interface PipPosition {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

/** Gap kept to the window's edges, px. */
const MARGIN = 8
/** The title bar moves the window and holds its buttons, so the card stays below it. */
const TITLE_BAR = 40

const TOP = TITLE_BAR + MARGIN

function fraction(px: number, start: number, room: number): number {
  return room > 0 ? Math.min(1, Math.max(0, (px - start) / room)) : 0
}

/** The position for a card whose top-left corner is at `left`, `top`, kept inside the window. */
export function pipPositionAt(left: number, top: number, card: Size, view: Size): PipPosition {
  return {
    x: fraction(left, MARGIN, view.width - card.width - 2 * MARGIN),
    y: fraction(top, TOP, view.height - card.height - TOP - MARGIN),
  }
}

/** The same position in CSS, which follows the window as it is resized. */
export function pipStyle({ x, y }: PipPosition, card: Size) {
  return {
    left: `calc(${MARGIN}px + ${x} * (100vw - ${card.width + 2 * MARGIN}px))`,
    top: `calc(${TOP}px + ${y} * (100vh - ${card.height + TOP + MARGIN}px))`,
    right: 'auto',
    bottom: 'auto',
  }
}
