import {
  isComputed,
  rollExpression,
  type FieldValue,
  type SheetField,
  type SheetNumbers,
} from '@share/shared/sheet'
import { Dices, ImagePlus, Minus, Plus } from 'lucide-react'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Drawing a sheet: a parchment page measured in millimetres, and the body of
 * each field type. The filled character sheet and the editor both use it.
 */

/** Text sizes in mm, so they scale with the page. */
const TEXT_MM = { sm: 2.8, md: 3.5, lg: 5 } as const
const LABEL_MM = 2.3

export function SheetPaper({
  size,
  scale,
  children,
  className,
  ...rest
}: {
  size: { w: number; h: number }
  scale: number
  children: ReactNode
  className?: string
} & Omit<React.ComponentProps<'div'>, 'children'>) {
  return (
    <div
      {...rest}
      className={cn(
        'bg-parchment text-ink relative shrink-0 overflow-hidden rounded-sm shadow-xl shadow-black/40',
        className,
      )}
      style={{ width: size.w * scale, height: size.h * scale, ...rest.style }}
    >
      {children}
    </div>
  )
}

export const boxStyle = (f: SheetField, scale: number): CSSProperties => ({
  position: 'absolute',
  left: f.x * scale,
  top: f.y * scale,
  width: f.w * scale,
  height: f.h * scale,
})

export interface FieldHandlers {
  /** The caller may change this field. */
  editable: boolean
  onChange: (value: FieldValue | null) => void
  /** Rolls a dice expression with a label ("Furtividade"). */
  onRoll?: (label: string, expr: string) => void
  /** Uploads an image for an image field. */
  onImage?: (file: File) => void
}

const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`)
const asNumber = (v: FieldValue | undefined) => (typeof v === 'number' ? v : undefined)

/** One field's content, filling its box. `preview` draws it without inputs (the editor). */
export function FieldBody({
  field: f,
  value,
  numbers,
  scale,
  preview = false,
  handlers,
}: {
  field: SheetField
  value: FieldValue | undefined
  numbers: SheetNumbers
  scale: number
  preview?: boolean
  handlers: FieldHandlers
}) {
  const text = TEXT_MM[f.size ?? 'md'] * scale
  const label = LABEL_MM * scale
  const align = f.align ?? 'left'
  const editable = handlers.editable && !preview
  const labelEl = (className?: string) =>
    f.label ? (
      <span
        className={cn('block truncate font-semibold tracking-wide uppercase opacity-70', className)}
        style={{ fontSize: label, lineHeight: 1.4, textAlign: align }}
      >
        {f.label}
      </span>
    ) : null
  const inputClass =
    'w-full min-w-0 bg-transparent outline-none placeholder:text-ink/30 focus:bg-ink/5 disabled:opacity-100'
  const roll = (rollLabel: string, template: string | undefined) => {
    if (!template || !handlers.onRoll) return
    const expr = rollExpression(template, numbers)
    if (expr) handlers.onRoll(rollLabel, expr)
  }

  switch (f.type) {
    case 'title':
      return (
        <div
          className="font-display border-ink/60 flex h-full items-end border-b-2 font-bold tracking-wider uppercase"
          style={{ fontSize: text * 1.15, justifyContent: alignFlex(align) }}
        >
          <span className="truncate">{f.label}</span>
        </div>
      )

    case 'text':
      return (
        <div className="border-ink/40 flex h-full flex-col justify-end border-b">
          {labelEl()}
          {preview ? (
            <span className="truncate" style={{ fontSize: text, textAlign: align }}>
              {typeof value === 'string' ? value : ''}
            </span>
          ) : (
            <input
              aria-label={f.label || f.key}
              className={inputClass}
              style={{ fontSize: text, textAlign: align }}
              value={typeof value === 'string' ? value : ''}
              disabled={!editable}
              maxLength={500}
              onChange={(e) => handlers.onChange(e.target.value)}
            />
          )}
        </div>
      )

    case 'longtext':
      return (
        <div className="border-ink/40 flex h-full flex-col rounded-sm border p-[1.5%]">
          {labelEl('mb-0.5')}
          <textarea
            aria-label={f.label || f.key}
            className={cn(inputClass, 'flex-1 resize-none leading-snug')}
            style={{ fontSize: text * 0.9 }}
            value={typeof value === 'string' ? value : ''}
            disabled={!editable}
            readOnly={preview}
            tabIndex={preview ? -1 : undefined}
            maxLength={5000}
            onChange={(e) => handlers.onChange(e.target.value)}
          />
        </div>
      )

    case 'number': {
      const computed = isComputed(f)
      const n = computed ? numbers[f.key] : (asNumber(value) ?? f.default)
      return (
        <div
          className={cn(
            'border-ink/50 flex h-full flex-col justify-center rounded-sm border px-[4%]',
            computed && 'bg-ink/5',
          )}
        >
          {labelEl()}
          {computed || preview ? (
            <span className="truncate font-semibold" style={{ fontSize: text, textAlign: align }}>
              {n ?? ''}
            </span>
          ) : (
            <NumberInput
              label={f.label || f.key}
              value={n}
              disabled={!editable}
              className={cn(inputClass, 'font-semibold')}
              style={{ fontSize: text, textAlign: align }}
              onCommit={(v) => handlers.onChange(v)}
            />
          )}
        </div>
      )
    }

    case 'attribute': {
      const n = asNumber(value) ?? f.default ?? 0
      const mod = numbers[`${f.key}_mod`] ?? n
      const rollable = !!f.roll && !!handlers.onRoll && !preview
      return (
        <div className="border-ink/60 flex h-full flex-col items-center justify-between rounded-md border-2 py-[3%]">
          <button
            type="button"
            disabled={!rollable}
            onClick={() => roll(f.label, f.roll)}
            className="enabled:hover:text-accent flex items-center gap-0.5 font-semibold tracking-wide uppercase disabled:cursor-default"
            style={{ fontSize: label }}
            title={rollable ? `Rolar ${f.label}` : undefined}
          >
            {f.label}
            {rollable && <Dices style={{ width: label, height: label }} />}
          </button>
          {preview ? (
            <span className="font-bold" style={{ fontSize: text * 1.5 }}>
              {n}
            </span>
          ) : (
            <NumberInput
              label={f.label || f.key}
              value={n}
              disabled={!editable}
              className={cn(inputClass, 'text-center font-bold')}
              style={{ fontSize: text * 1.5 }}
              onCommit={(v) => handlers.onChange(v)}
            />
          )}
          {f.mod ? (
            <button
              type="button"
              disabled={!rollable}
              onClick={() => roll(f.label, f.roll)}
              className="border-ink/60 bg-parchment enabled:hover:bg-ink/10 rounded-full border px-[10%] font-semibold"
              style={{ fontSize: text * 0.9 }}
            >
              {signed(mod)}
            </button>
          ) : (
            <span />
          )}
        </div>
      )
    }

    case 'resource': {
      const obj = value && typeof value === 'object' && !Array.isArray(value) ? value : null
      const current = obj?.value ?? 0
      const max = f.max ? (numbers[`${f.key}_max`] ?? 0) : (obj?.max ?? 0)
      const set = (next: { value?: number; max?: number }) =>
        handlers.onChange({
          value: next.value ?? current,
          ...(f.max ? {} : { max: next.max ?? max }),
        })
      const pct = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0
      return (
        <div className="border-ink/60 flex h-full flex-col justify-between rounded-md border-2 px-[2%] py-[1.5%]">
          {labelEl()}
          <div
            className="flex items-center justify-center gap-[3%]"
            style={{ fontSize: text * 1.2 }}
          >
            {editable && (
              <button
                type="button"
                aria-label={`Tirar 1 de ${f.label}`}
                onClick={() => set({ value: current - 1 })}
                className="hover:bg-ink/10 rounded-full"
              >
                <Minus style={{ width: text, height: text }} />
              </button>
            )}
            {preview ? (
              <span className="font-bold">{current}</span>
            ) : (
              <NumberInput
                label={`${f.label} atual`}
                value={current}
                disabled={!editable}
                className={cn(inputClass, 'w-[3ch] text-right font-bold')}
                onCommit={(v) => set({ value: v ?? 0 })}
              />
            )}
            <span className="opacity-60">/</span>
            {f.max || preview ? (
              <span className="font-semibold opacity-80">{max}</span>
            ) : (
              <NumberInput
                label={`${f.label} máximo`}
                value={max}
                disabled={!editable}
                className={cn(inputClass, 'w-[3ch] font-semibold')}
                onCommit={(v) => set({ max: v ?? 0 })}
              />
            )}
            {editable && (
              <button
                type="button"
                aria-label={`Somar 1 a ${f.label}`}
                onClick={() => set({ value: current + 1 })}
                className="hover:bg-ink/10 rounded-full"
              >
                <Plus style={{ width: text, height: text }} />
              </button>
            )}
          </div>
          <div className="bg-ink/15 h-[8%] min-h-1 overflow-hidden rounded-full">
            <div className="h-full rounded-full bg-[#9a2b1f]" style={{ width: `${pct * 100}%` }} />
          </div>
        </div>
      )
    }

    case 'checkboxes': {
      const marks = Array.isArray(value) ? (value as boolean[]) : []
      const box = Math.min(f.h * scale * 0.8, label * 2.2)
      return (
        <div
          className="flex h-full items-center gap-[3%]"
          style={{ justifyContent: alignFlex(align) }}
        >
          {labelEl('mr-1')}
          {Array.from({ length: f.count }, (_, i) => (
            <button
              key={i}
              type="button"
              role="checkbox"
              aria-checked={!!marks[i]}
              aria-label={`${f.label || f.key} ${i + 1}`}
              disabled={!editable}
              onClick={() => {
                const next = Array.from({ length: f.count }, (_, j) => !!marks[j])
                next[i] = !next[i]
                handlers.onChange(next)
              }}
              className={cn(
                'border-ink/70 shrink-0 rounded-[2px] border-[1.5px]',
                marks[i] ? 'bg-ink' : 'enabled:hover:bg-ink/10',
              )}
              style={{ width: box, height: box }}
            />
          ))}
        </div>
      )
    }

    case 'select': {
      const index = typeof value === 'number' ? value : 0
      return (
        <div className="border-ink/40 flex h-full flex-col justify-end border-b">
          {labelEl()}
          <select
            aria-label={f.label || f.key}
            disabled={!editable}
            value={index}
            onChange={(e) => handlers.onChange(Number(e.target.value))}
            className={cn(inputClass, 'cursor-pointer appearance-none disabled:cursor-default')}
            style={{ fontSize: Math.min(text, f.h * scale * 0.6), textAlign: align }}
          >
            {f.options.map((o, i) => (
              <option key={i} value={i} className="bg-surface text-fg">
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )
    }

    case 'list': {
      const rows = Array.isArray(value) ? (value as string[]) : []
      return (
        <div className="border-ink/40 flex h-full flex-col rounded-sm border px-[1.5%] py-[1%]">
          {labelEl()}
          <div className="flex flex-1 flex-col">
            {Array.from({ length: f.rows }, (_, i) => (
              <input
                key={i}
                aria-label={`${f.label || f.key}, linha ${i + 1}`}
                className={cn(inputClass, 'border-ink/25 flex-1 border-b last:border-b-0')}
                style={{ fontSize: text * 0.9 }}
                value={rows[i] ?? ''}
                disabled={!editable}
                readOnly={preview}
                tabIndex={preview ? -1 : undefined}
                maxLength={200}
                onChange={(e) => {
                  const next = Array.from({ length: f.rows }, (_, j) => rows[j] ?? '')
                  next[i] = e.target.value
                  while (next.length && !next[next.length - 1]) next.pop()
                  handlers.onChange(next)
                }}
              />
            ))}
          </div>
        </div>
      )
    }

    case 'roll': {
      const expr = rollExpression(f.roll, numbers)
      const rollable = !!handlers.onRoll && !preview && !!expr
      return (
        <button
          type="button"
          disabled={!rollable}
          onClick={() => roll(f.label, f.roll)}
          title={expr ? `Rolar ${expr}` : 'Rolagem inválida'}
          className="group enabled:hover:bg-ink/10 flex h-full w-full items-center gap-[2%] rounded-sm px-[1%] text-left disabled:cursor-default"
          style={{ fontSize: Math.min(text, f.h * scale * 0.62) }}
        >
          <Dices
            className="shrink-0 opacity-60 group-enabled:group-hover:opacity-100"
            style={{ width: '1em', height: '1em' }}
          />
          <span className="min-w-0 flex-1 truncate">{f.label}</span>
          <span className="shrink-0 font-semibold tabular-nums opacity-80">{rollHint(expr)}</span>
        </button>
      )
    }

    case 'image': {
      const url = typeof value === 'string' && value ? value : null
      return (
        <ImageField
          label={f.label}
          url={url}
          editable={editable && !!handlers.onImage}
          onFile={(file) => handlers.onImage?.(file)}
          scale={scale}
        />
      )
    }
  }
}

/** What a roll button shows: the bonus of a plain d20 test (“+5”), else the dice. */
function rollHint(expr: string | null): string {
  if (!expr) return '?'
  if (!expr.startsWith('1d20')) return expr
  const rest = expr.slice(4)
  return /^[+-]\d+$/.test(rest) || rest === '' ? rest || '+0' : expr
}

function alignFlex(align: 'left' | 'center' | 'right') {
  return align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'
}

function ImageField({
  label,
  url,
  editable,
  onFile,
  scale,
}: {
  label: string
  url: string | null
  editable: boolean
  onFile: (file: File) => void
  scale: number
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <button
      type="button"
      disabled={!editable}
      onClick={() => input.current?.click()}
      className="border-ink/50 enabled:hover:bg-ink/5 flex h-full w-full items-center justify-center overflow-hidden rounded-md border-2 border-dashed disabled:cursor-default"
      aria-label={editable ? `Escolher ${label || 'imagem'}` : label}
    >
      {url ? (
        <img src={url} alt={label} className="h-full w-full object-cover" draggable={false} />
      ) : (
        <span
          className="flex flex-col items-center gap-1 opacity-50"
          style={{ fontSize: LABEL_MM * scale }}
        >
          <ImagePlus style={{ width: 6 * scale, height: 6 * scale }} />
          {label}
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onFile(file)
          e.target.value = ''
        }}
      />
    </button>
  )
}

/** A number input that lets the user type freely and commits valid numbers. */
function NumberInput({
  label,
  value,
  onCommit,
  disabled,
  className,
  style,
}: {
  label: string
  value: number | undefined
  onCommit: (value: number | null) => void
  disabled?: boolean
  className?: string
  style?: CSSProperties
}) {
  /** What the user is typing; null when not editing (shows `value`). */
  const [typing, setTyping] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      disabled={disabled}
      className={className}
      style={style}
      value={typing ?? (value === undefined ? '' : String(value))}
      onFocus={(e) => e.target.select()}
      onBlur={() => setTyping(null)}
      onChange={(e) => {
        const raw = e.target.value.replace(',', '.').replace('−', '-')
        setTyping(raw)
        if (raw.trim() === '') onCommit(null)
        else if (/^-?\d+(\.\d+)?$/.test(raw.trim())) onCommit(Number(raw))
      }}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
        e.preventDefault()
        setTyping(null)
        onCommit((value ?? 0) + (e.key === 'ArrowUp' ? 1 : -1))
      }}
    />
  )
}
