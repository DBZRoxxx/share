/**
 * Where the user left a floating card: 0–1 along the space it can move in, so
 * it stays on screen (and at its edge) whatever the window's or its own size.
 */
export interface CardPosition {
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
export function cardPositionAt(left: number, top: number, card: Size, view: Size): CardPosition {
  return {
    x: fraction(left, MARGIN, view.width - card.width - 2 * MARGIN),
    y: fraction(top, TOP, view.height - card.height - TOP - MARGIN),
  }
}

/**
 * The same position in CSS, which follows the window and the card as they
 * change size: `translate` takes back the card's own share of the space.
 */
export function cardStyle({ x, y }: CardPosition) {
  return {
    left: `calc(${MARGIN}px + ${x} * (100vw - ${2 * MARGIN}px))`,
    top: `calc(${TOP}px + ${y} * (100vh - ${TOP + MARGIN}px))`,
    right: 'auto',
    bottom: 'auto',
    translate: `${-100 * x}% ${-100 * y}%`,
  }
}
