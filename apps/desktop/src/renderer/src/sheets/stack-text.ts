/** Line heights when the box is short: the least that does not cut accents or tails. */
const TIGHT_LABEL = 1.1
const TIGHT_TEXT = 1.15

/**
 * How a label and the line under it share a box `room` px tall: at their
 * sizes when they fit; else with tighter lines, then a smaller text (down to
 * the label's size) and, at last, both smaller. The label is never cut.
 */
export function stackText(label: number, text: number, room: number) {
  if (label * 1.4 + text * 1.5 <= room) {
    return { label, text, labelHeight: label * 1.4, textHeight: text * 1.5 }
  }
  const space = Math.max(0, room)
  let small = Math.min(text, (space - label * TIGHT_LABEL) / TIGHT_TEXT)
  let head = label
  if (small < Math.min(label, text)) {
    const k = Math.min(1, space / (label * TIGHT_LABEL + Math.min(label, text) * TIGHT_TEXT))
    head = label * k
    small = Math.min(label, text) * k
  }
  return {
    label: head,
    text: small,
    labelHeight: head * TIGHT_LABEL,
    textHeight: small * TIGHT_TEXT,
  }
}
