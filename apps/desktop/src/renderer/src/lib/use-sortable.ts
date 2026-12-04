import { useRef, useState } from 'react'

/** Pixels the pointer must move before a drag starts, so a plain click still works. */
const DRAG_THRESHOLD = 4

/**
 * A list reordered by dragging its rows up and down (or with the arrow keys
 * on a grip). Rows carry `rowAttr` with their id; elements marked
 * `data-no-drag` never start a drag. The new order shows right away and until
 * `onCommit` settles (by then the caller's data has the new order).
 */
export function useSortable<T extends HTMLElement>({
  ids,
  rowAttr,
  enabled,
  minIndex = 0,
  onCommit,
}: {
  /** The order as saved. */
  ids: string[]
  /** The attribute holding each row's id, e.g. `data-class-row`. */
  rowAttr: string
  enabled: boolean
  /** Rows above this index never move and nothing is dropped above them. */
  minIndex?: number
  onCommit: (ids: string[]) => Promise<unknown>
}) {
  // The order shown while dragging and until the save settles.
  const [pending, setPending] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const listRef = useRef<T>(null)
  const swallowClick = useRef(false)
  const order = pending
    ? [...pending.filter((id) => ids.includes(id)), ...ids.filter((id) => !pending.includes(id))]
    : ids

  const commit = (next: string[]) => {
    if (next.join() === ids.join()) return setPending(null)
    setPending(next)
    void onCommit(next).finally(() => setPending(null))
  }

  const moveTo = (list: string[], id: string, index: number) => {
    const rest = list.filter((x) => x !== id)
    const at = Math.min(Math.max(index, minIndex), rest.length)
    return [...rest.slice(0, at), id, ...rest.slice(at)]
  }

  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0 || !enabled || (e.target as Element).closest('[data-no-drag]')) return
    const startY = e.clientY
    const start = order
    let current = start
    let dragging = false

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < DRAG_THRESHOLD) return
        dragging = true
        setDragId(id)
        setPending(start)
        document.body.style.cursor = 'grabbing'
        document.body.style.userSelect = 'none'
      }
      // Where it lands: past the middle of every other row above the pointer.
      const rows = listRef.current?.querySelectorAll<HTMLElement>(`[${rowAttr}]`) ?? []
      let index = 0
      for (const row of rows) {
        if (row.getAttribute(rowAttr) === id) continue
        const r = row.getBoundingClientRect()
        if (ev.clientY > r.top + r.height / 2) index++
      }
      const next = moveTo(current, id, index)
      if (next.join() !== current.join()) {
        current = next
        setPending(next)
      }
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (!dragging) return
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setDragId(null)
      swallowClick.current = true
      setTimeout(() => (swallowClick.current = false), 0)
      commit(current)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  /** On a row's grip: the arrow keys move it one place. */
  const onKeyDown = (e: React.KeyboardEvent, id: string) => {
    if (!enabled || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    e.preventDefault()
    const i = order.indexOf(id)
    commit(moveTo(order, id, e.key === 'ArrowUp' ? i - 1 : i + 1))
  }

  /** On the list: the click that ends a drag doesn't also open or pick the row. */
  const onClickCapture = (e: React.MouseEvent) => {
    if (!swallowClick.current) return
    e.stopPropagation()
    e.preventDefault()
  }

  return { order, dragId, listRef, onPointerDown, onKeyDown, onClickCapture }
}
