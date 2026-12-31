import { useLayoutEffect, useRef, useState } from 'react'

/**
 * Pixels per millimetre so a page `widthMm` wide fits its container (minus
 * `padding` px), between `min` and `max`.
 */
export function useFitScale(widthMm: number, { padding = 48, min = 1.6, max = 4.2 } = {}) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(3)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      const s = (el.clientWidth - padding) / widthMm
      setScale(Math.max(min, Math.min(max, s)))
    }
    fit()
    // The window it is in, which may be a separate one.
    const { ResizeObserver: Observer } = el.ownerDocument.defaultView ?? window
    const observer = new Observer(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [widthMm, padding, min, max])
  return { ref, scale }
}
