import { useRef, useState, type DragEvent, type PointerEvent } from 'react'
import { usePrefs } from '@/stores/prefs'
import { cardPositionAt, cardStyle, type CardPosition, type Size } from './card-position'

/** Moving less than this is a click, not a drag, px. */
const DRAG_THRESHOLD = 4

/** Where the pointer went down, and the card at that moment. */
interface DragStart {
  x: number
  y: number
  left: number
  top: number
  card: Size
}

/**
 * Dragging a floating card by anything that is not a control (a button, or
 * inside `data-no-drag`). Where it lands is saved in the `pref` preference;
 * `style` is undefined until the user moves it.
 */
export function useCardDrag(pref: 'watchPip' | 'musicCard') {
  const saved = usePrefs((s) => s[pref])
  const [moving, setMoving] = useState<CardPosition | null>(null)
  const start = useRef<DragStart | null>(null)

  const positionFor = (e: PointerEvent): CardPosition | null => {
    const from = start.current
    if (!from) return null
    return cardPositionAt(
      from.left + e.clientX - from.x,
      from.top + e.clientY - from.y,
      from.card,
      { width: window.innerWidth, height: window.innerHeight },
    )
  }
  const stop = () => {
    start.current = null
    setMoving(null)
  }

  const position = moving ?? saved
  return {
    dragging: !!moving,
    style: position ? cardStyle(position) : undefined,
    handlers: {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || (e.target as Element).closest('button, [data-no-drag]')) return
        const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
        start.current = { x: e.clientX, y: e.clientY, left, top, card: { width, height } }
        // From the start: a quick flick leaves the card before its first move.
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const from = start.current
        if (!from) return
        const distance = Math.hypot(e.clientX - from.x, e.clientY - from.y)
        if (!moving && distance < DRAG_THRESHOLD) return
        setMoving(positionFor(e))
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        if (moving) usePrefs.getState().set({ [pref]: positionFor(e) })
        stop()
      },
      onPointerCancel: stop,
      // The browser's own drag of the cover image would cancel this one.
      onDragStart: (e: DragEvent) => e.preventDefault(),
    },
  }
}
