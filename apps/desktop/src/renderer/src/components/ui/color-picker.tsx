import { X } from 'lucide-react'
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  clamp01,
  clampByte,
  hexToRgb,
  hsvToRgb,
  normalizeHex,
  rgbToHex,
  rgbToHsv,
  type Hsv,
  type Rgb,
} from '@/lib/color'

/** Shown in the fields while there is no color yet. */
const FALLBACK = '#e0a43a'
const HUES =
  'linear-gradient(to right, #f00 0%, #ff0 16.67%, #0f0 33.33%, #0ff 50%, #00f 66.67%, #f0f 83.33%, #f00 100%)'

const toHsv = (hex: string) => rgbToHsv(hexToRgb(hex) ?? hexToRgb(FALLBACK)!)
const toHex = (hsv: Hsv) => rgbToHex(hsvToRgb(hsv))

/** Arrow keys: a small step, or a big one with Shift. */
const keyStep = (e: KeyboardEvent, small: number) => (e.shiftKey ? small * 10 : small)

/**
 * Follows the pointer over an element while the button is held: `onPoint`
 * gets where it is, from 0 to 1 across and down the element.
 */
function dragHandlers(onPoint: (x: number, y: number) => void) {
  const point = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    onPoint(clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height))
  }
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.focus()
      e.currentTarget.setPointerCapture(e.pointerId)
      point(e)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e)
    },
  }
}

/**
 * A color picker: a continuous gradient to drag over (saturation across,
 * brightness down) for the hue picked on the rainbow bar below it, then the
 * exact color as hex and as red, green and blue from 0 to 255. Arrow keys
 * work on both (Shift for bigger steps).
 * `value` is `#rrggbb` or `null` (no color); `onClear` adds a "none" button.
 */
export function ColorPicker({
  value,
  onChange,
  onClear,
  clearLabel = 'Sem cor',
}: {
  value: string | null
  onChange: (color: string) => void
  onClear?: () => void
  clearLabel?: string
}) {
  const color = value ? (normalizeHex(value) ?? FALLBACK) : null
  const rgb = hexToRgb(color ?? FALLBACK)!

  // Kept apart from the hex: in a gray or black the hue is lost, and the
  // gradient should stay on the hue the user was on.
  const [hsv, setHsv] = useState(() => toHsv(color ?? FALLBACK))
  const [shown, setShown] = useState(color)
  if (shown !== color) {
    setShown(color)
    if (color && toHex(hsv) !== color) setHsv(toHsv(color))
  }

  const emit = (next: Hsv) => {
    setHsv(next)
    const hex = toHex(next)
    if (hex !== color) onChange(hex)
  }

  const area = dragHandlers((x, y) => emit({ ...hsv, s: x, v: 1 - y }))
  const hue = dragHandlers((x) => emit({ ...hsv, h: x * 360 }))

  const onAreaKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = keyStep(e, 0.01)
    const move = {
      ArrowLeft: { s: hsv.s - d },
      ArrowRight: { s: hsv.s + d },
      ArrowUp: { v: hsv.v + d },
      ArrowDown: { v: hsv.v - d },
    }[e.key]
    if (!move) return
    e.preventDefault()
    const next = { ...hsv, ...move }
    emit({ h: next.h, s: clamp01(next.s), v: clamp01(next.v) })
  }

  const onHueKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
    if (d === undefined) return
    e.preventDefault()
    emit({ ...hsv, h: Math.min(360, Math.max(0, hsv.h + d * keyStep(e, 1))) })
  }

  const current = toHex(hsv)
  const pureHue = toHex({ h: hsv.h, s: 1, v: 1 })

  return (
    <div className="flex w-[288px] flex-col gap-3">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Saturação e brilho"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturação ${Math.round(hsv.s * 100)}%, brilho ${Math.round(hsv.v * 100)}%`}
        {...area}
        onKeyDown={onAreaKey}
        className="focus-visible:ring-accent relative h-40 cursor-crosshair touch-none rounded-lg outline-none focus-visible:ring-2"
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), ${pureHue}`,
        }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5),0_2px_4px_rgba(0,0,0,0.5)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: current }}
        />
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Matiz"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        {...hue}
        onKeyDown={onHueKey}
        className="focus-visible:ring-accent relative h-3 cursor-pointer touch-none rounded-full outline-none focus-visible:ring-2"
        style={{ background: HUES }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5),0_2px_4px_rgba(0,0,0,0.5)]"
          style={{ left: `${(hsv.h / 360) * 100}%`, background: pureHue }}
        />
      </div>

      <div className="flex items-end gap-2">
        <span
          aria-hidden
          className="border-border size-9 shrink-0 rounded-lg border"
          style={{
            background:
              color ??
              'repeating-conic-gradient(var(--color-surface-3) 0 25%, transparent 0 50%) 0 0 / 10px 10px',
          }}
        />
        <HexField value={color} onChange={onChange} />
        {(['r', 'g', 'b'] as const).map((channel) => (
          <ByteField
            key={channel}
            channel={channel}
            value={color ? rgb[channel] : null}
            placeholder={rgb[channel]}
            onChange={(n) => onChange(rgbToHex({ ...rgb, [channel]: n }))}
          />
        ))}
      </div>

      {onClear && (
        <button
          type="button"
          onClick={onClear}
          disabled={!color}
          className="text-muted hover:bg-surface-2 hover:text-fg flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs transition-colors disabled:opacity-50"
        >
          <X className="size-3.5" />
          {clearLabel}
        </button>
      )}
    </div>
  )
}

/** The color as hex: typed freely, applied on Enter or when leaving the field if it is a color. */
function HexField({
  value,
  onChange,
}: {
  value: string | null
  onChange: (color: string) => void
}) {
  const [draft, setDraft] = useState(value ?? '')
  // A color picked elsewhere (gradient, RGB) replaces what was being typed.
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setDraft(value ?? '')
  }
  const apply = () => {
    const hex = normalizeHex(draft)
    if (hex) {
      if (hex !== value) onChange(hex)
      setDraft(hex)
    } else setDraft(value ?? '')
  }
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="text-muted text-[10px] font-semibold uppercase">Hex</span>
      <input
        value={draft}
        spellCheck={false}
        maxLength={7}
        placeholder={FALLBACK}
        aria-label="Cor em hexadecimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            apply()
          }
        }}
        className="border-border bg-surface-2 text-fg focus:border-accent h-8 w-full rounded-lg border px-2 font-mono text-xs outline-none"
      />
    </label>
  )
}

const CHANNEL_NAMES: Record<keyof Rgb, string> = { r: 'Vermelho', g: 'Verde', b: 'Azul' }

/** One of red, green and blue, 0 to 255: applied as it is typed; may be empty meanwhile. */
function ByteField({
  channel,
  value,
  placeholder,
  onChange,
}: {
  channel: keyof Rgb
  value: number | null
  placeholder: number
  onChange: (n: number) => void
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  const [shown, setShown] = useState(value)
  if (shown !== value) {
    setShown(value)
    setDraft(value === null ? '' : String(value))
  }
  return (
    <label className="flex w-11 flex-col gap-0.5">
      <span className="text-muted text-center text-[10px] font-semibold uppercase">{channel}</span>
      <input
        type="number"
        min={0}
        max={255}
        inputMode="numeric"
        aria-label={`${CHANNEL_NAMES[channel]} (0 a 255)`}
        value={draft}
        placeholder={String(placeholder)}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value === '') return
          const n = clampByte(Number(e.target.value))
          if (n !== value) onChange(n)
        }}
        onBlur={() => setDraft(value === null ? '' : String(value))}
        className="border-border bg-surface-2 text-fg focus:border-accent h-8 w-full [appearance:textfield] rounded-lg border px-1 text-center text-xs tabular-nums outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
    </label>
  )
}
