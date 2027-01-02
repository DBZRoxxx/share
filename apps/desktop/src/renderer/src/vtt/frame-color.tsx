import type { TokenData } from '@share/shared/vtt'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ColorChoice } from '@/components/color-choice'
import { DICE_COLORS } from '@/table/dice-color'
import { DEFAULT_RIM_COLOR } from './token-rim'

/** Dragging through the color picker sends only where it stops. */
const SETTLE_MS = 300

/** The color of a token's rim. */
export function FrameColor({
  data,
  onChange,
}: {
  data: TokenData
  onChange: (patch: Partial<TokenData>) => void
}) {
  const [draft, setDraft] = useState<string | null | undefined>(undefined)
  const waiting = useRef<string | null | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const change = useRef(onChange)
  useEffect(() => {
    change.current = onChange
  })
  const send = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const frameColor = waiting.current
    if (frameColor === undefined) return
    waiting.current = undefined
    change.current({ frameColor })
  }, [])
  // Closing the menu sends what was just picked.
  useEffect(() => send, [send])
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <span className="text-muted">Cor da borda</span>
      <ColorChoice
        value={draft === undefined ? (data.frameColor ?? null) : draft}
        colors={DICE_COLORS}
        none="Dourada (padrão)"
        usual={DEFAULT_RIM_COLOR}
        onChange={(color) => {
          setDraft(color)
          waiting.current = color
          if (timer.current) clearTimeout(timer.current)
          timer.current = setTimeout(send, SETTLE_MS)
        }}
      />
    </div>
  )
}
