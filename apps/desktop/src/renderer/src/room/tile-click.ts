import { useEffect, useRef, type MouseEvent } from 'react'

/** How long a click waits to make sure it is not the start of a double-click. */
const DOUBLE_CLICK_MS = 220

/**
 * A tile's click and double-click without one firing the other: the click
 * waits a moment and is dropped if a second click turns it into a
 * double-click.
 */
export function useTileClick(onClick: () => void, onDoubleClick: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const cancel = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  return {
    onClick: (e: MouseEvent) => {
      if (e.button !== 0 || e.detail > 1) return
      cancel()
      timer.current = setTimeout(() => {
        timer.current = null
        onClick()
      }, DOUBLE_CLICK_MS)
    },
    onDoubleClick: () => {
      cancel()
      onDoubleClick()
    },
  }
}

/** Keeps a click inside a tile's own controls from reaching the tile. */
export const stopTileClick = {
  onClick: (e: MouseEvent) => e.stopPropagation(),
  onDoubleClick: (e: MouseEvent) => e.stopPropagation(),
}
