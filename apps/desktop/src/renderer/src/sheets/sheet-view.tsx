import {
  isComputed,
  isInventory,
  LIST_NAME_MAX,
  LIST_TEXT_MAX,
  listCell,
  listColumns,
  listItems,
  listRows,
  QUANTITY_COLUMN,
  quantityColumn,
  resourceValue,
  rollExpression,
  rowCell,
  rowsMax,
  sortedRows,
  type FieldType,
  type FieldValue,
  type ListCell,
  type ListColumn,
  type ListRow,
  type SheetField,
  type SheetNumbers,
  withCell,
} from '@share/shared/sheet'
import type { RollMode } from '@share/shared/table'
import {
  Backpack,
  Crown,
  Dices,
  EyeOff,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  Users,
} from 'lucide-react'
import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { confirmAction } from '@/components/confirm-dialog'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '@/components/ui/primitives'
import { ItemFormDialog } from '@/items/item-form'
import { ItemPicture } from '@/items/item-picture'
import { cn } from '@/lib/utils'
import { stackText } from './stack-text'

/**
 * Drawing a sheet: a parchment page measured in millimetres, and the body of
 * each field type. The filled character sheet and the editor both use it.
 */

/** The named text sizes in mm, so they scale with the page. */
const TEXT_MM = { sm: 2.8, md: 3.5, lg: 5 } as const
const MM_PER_PX = 25.4 / 96
/** How much bigger than its named size each type draws its main text. */
const TEXT_FACTOR: Partial<Record<FieldType, number>> = {
  title: 1.15,
  longtext: 0.9,
  attribute: 1.5,
  resource: 1.2,
  list: 0.9,
}

/** The size of a field's main text, in px at 100% zoom. */
export const textPx = (f: SheetField): number =>
  typeof f.size === 'number'
    ? f.size
    : Math.round((TEXT_MM[f.size ?? 'md'] * (TEXT_FACTOR[f.type] ?? 1)) / MM_PER_PX)

/** The base text size in mm: `factor` times it is exactly the size chosen in px. */
const baseMm = (f: SheetField, factor: number) =>
  typeof f.size === 'number' ? (f.size * MM_PER_PX) / factor : TEXT_MM[f.size ?? 'md']

/** Named sizes shrink to fit the box; a size chosen in px is kept. */
const fit = (f: SheetField, text: number, max: number) =>
  typeof f.size === 'number' ? text : Math.min(text, max)
const LABEL_MM = 2.3

/** A resource's bar without a color of its own. */
export const BAR_COLOR = '#9a2b1f'

export function SheetPaper({
  size,
  scale,
  children,
  className,
  background,
  backgroundOpacity = 1,
  ...rest
}: {
  size: { w: number; h: number }
  scale: number
  children: ReactNode
  className?: string
  /** The page of an imported PDF, behind the fields (ficha fiel). */
  background?: string | null
  backgroundOpacity?: number
} & Omit<React.ComponentProps<'div'>, 'children'>) {
  return (
    <div
      {...rest}
      className={cn(
        'text-ink relative shrink-0 overflow-hidden rounded-sm shadow-xl shadow-black/40',
        background ? 'bg-white' : 'bg-parchment',
        className,
      )}
      style={{ width: size.w * scale, height: size.h * scale, ...rest.style }}
    >
      {background && (
        <img
          src={background}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full select-none"
          style={{ opacity: backgroundOpacity }}
        />
      )}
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
  /** Rolls a dice expression with a label ("Furtividade"); a click rolls in public. */
  onRoll?: (label: string, expr: string, mode?: RollMode) => void
  /** Who may see the result, offered on right click (none: no menu). */
  rollModes?: readonly RollMode[]
  /** Uploads an image for an image field; the field shows it is busy until it settles. */
  onImage?: (file: File) => Promise<void>
  /** Keeps a picture for an inventory's item; gives back its URL. */
  onItemImage?: (file: File) => Promise<string>
  /** Opens the Mestre's items to put one in this inventory. */
  onPickItem?: () => void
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
  bare = false,
  handlers,
}: {
  field: SheetField
  value: FieldValue | undefined
  numbers: SheetNumbers
  scale: number
  preview?: boolean
  /** Over a PDF page (ficha fiel): no labels or borders, the page prints them. */
  bare?: boolean
  handlers: FieldHandlers
}) {
  if (bare) {
    return (
      <BareFieldBody
        field={f}
        value={value}
        numbers={numbers}
        scale={scale}
        preview={preview}
        handlers={handlers}
      />
    )
  }
  const text = baseMm(f, TEXT_FACTOR[f.type] ?? 1) * scale
  const label = LABEL_MM * scale
  const align = f.align ?? 'left'
  const editable = handlers.editable && !preview
  // The label over one line of `size` px, in what the box has left for them.
  const stack = (size = text, taken = 2) =>
    stackText(f.label ? label : 0, size, f.h * scale - taken)
  const labelEl = (className?: string, fitted?: ReturnType<typeof stackText>) =>
    f.label ? (
      <span
        className={cn(
          'block shrink-0 truncate font-semibold tracking-wide uppercase opacity-70',
          className,
        )}
        style={{
          fontSize: fitted?.label ?? label,
          lineHeight: fitted ? `${fitted.labelHeight}px` : 1.4,
          textAlign: align,
        }}
      >
        {f.label}
      </span>
    ) : null
  const inputClass =
    'w-full min-w-0 bg-transparent outline-none placeholder:text-ink/30 focus:bg-ink/5 disabled:opacity-100'
  const roll = (template: string | undefined, mode?: RollMode) => {
    if (!template || !handlers.onRoll) return
    const expr = rollExpression(template, numbers)
    if (expr) handlers.onRoll(f.label, expr, mode)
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

    case 'text': {
      const fitted = stack()
      const line = {
        fontSize: fitted.text,
        height: fitted.textHeight,
        lineHeight: `${fitted.textHeight}px`,
        textAlign: align,
      }
      return (
        <div className="border-ink/40 flex h-full flex-col justify-end border-b">
          {labelEl('', fitted)}
          {preview ? (
            <span className="shrink-0 truncate" style={line}>
              {typeof value === 'string' ? value : ''}
            </span>
          ) : (
            <input
              aria-label={f.label || f.key}
              className={cn(inputClass, 'shrink-0')}
              style={line}
              value={typeof value === 'string' ? value : ''}
              disabled={!editable}
              maxLength={500}
              onChange={(e) => handlers.onChange(e.target.value)}
            />
          )}
        </div>
      )
    }

    case 'longtext':
      return (
        <div className="border-ink/40 flex h-full flex-col rounded-sm border p-[1.5%]">
          {labelEl('mb-0.5')}
          <textarea
            aria-label={f.label || f.key}
            className={cn(inputClass, 'min-h-0 flex-1 resize-none leading-snug')}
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
      const rollable = !!f.roll && !!handlers.onRoll && !preview
      const fitted = stack()
      const line = {
        fontSize: fitted.text,
        height: fitted.textHeight,
        lineHeight: `${fitted.textHeight}px`,
        textAlign: align,
      }
      return (
        <div
          className={cn(
            'border-ink/50 relative flex h-full flex-col justify-center rounded-sm border px-[4%]',
            computed && 'bg-ink/5',
          )}
        >
          {labelEl('', fitted)}
          {computed || preview ? (
            <span className="shrink-0 truncate font-semibold" style={line}>
              {n ?? ''}
            </span>
          ) : (
            <NumberInput
              label={f.label || f.key}
              value={n}
              disabled={!editable}
              className={cn(inputClass, 'shrink-0 font-semibold')}
              style={line}
              onCommit={(v) => handlers.onChange(v)}
            />
          )}
          {rollable && (
            <RollCorner
              size={label * 1.6}
              label={f.label}
              modes={handlers.rollModes}
              onRoll={(mode) => roll(f.roll, mode)}
            />
          )}
        </div>
      )
    }

    case 'attribute': {
      const n = asNumber(value) ?? f.default ?? 0
      const mod = numbers[`${f.key}_mod`] ?? n
      const rollable = !!f.roll && !!handlers.onRoll && !preview
      // The label, the score and the modifier under it shrink together.
      const tall = label * 1.5 + text * 1.5 * 1.5 + (f.mod ? text * 0.9 * 1.5 + 2 : 0)
      const k = Math.min(1, (f.h * scale - 4) / (tall + f.w * scale * 0.06))
      return (
        <div className="border-ink/60 flex h-full flex-col items-center justify-between rounded-md border-2 py-[3%]">
          <RollMenu
            modes={rollable ? handlers.rollModes : undefined}
            onRoll={(mode) => roll(f.roll, mode)}
          >
            <button
              type="button"
              disabled={!rollable}
              onClick={() => roll(f.roll)}
              className="enabled:hover:text-accent flex items-center gap-0.5 font-semibold tracking-wide uppercase disabled:cursor-default"
              style={{ fontSize: label * k }}
              title={rollable ? `Rolar ${f.label}` : undefined}
            >
              {f.label}
              {rollable && <Dices style={{ width: label * k, height: label * k }} />}
            </button>
          </RollMenu>
          {preview ? (
            <span className="font-bold" style={{ fontSize: text * 1.5 * k }}>
              {n}
            </span>
          ) : (
            <NumberInput
              label={f.label || f.key}
              value={n}
              disabled={!editable}
              className={cn(inputClass, 'text-center font-bold')}
              style={{ fontSize: text * 1.5 * k }}
              onCommit={(v) => handlers.onChange(v)}
            />
          )}
          {f.mod ? (
            <RollMenu
              modes={rollable ? handlers.rollModes : undefined}
              onRoll={(mode) => roll(f.roll, mode)}
            >
              <button
                type="button"
                disabled={!rollable}
                onClick={() => roll(f.roll)}
                className="border-ink/60 bg-parchment enabled:hover:bg-ink/10 rounded-full border px-[10%] font-semibold"
                style={{ fontSize: text * 0.9 * k }}
              >
                {signed(mod)}
              </button>
            </RollMenu>
          ) : (
            <span />
          )}
        </div>
      )
    }

    case 'resource': {
      const obj = resourceValue(value)
      const current = obj?.value ?? 0
      const max = f.max ? (numbers[`${f.key}_max`] ?? 0) : (obj?.max ?? 0)
      const set = (next: { value?: number; max?: number }) =>
        handlers.onChange({
          value: next.value ?? current,
          ...(f.max ? {} : { max: next.max ?? max }),
        })
      const pct = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0
      const pad = Math.min(f.w * 0.015, f.h * 0.04) * scale
      // Besides the text: the borders, the padding and the bar.
      const fitted = stack(text * 1.2, 5 + 2 * pad + Math.max(4, f.h * scale * 0.08))
      const icon = fitted.text / 1.2
      return (
        <div
          className="border-ink/60 flex h-full flex-col justify-between rounded-md border-2 px-[2%]"
          style={{ paddingBlock: pad }}
        >
          {labelEl('', fitted)}
          <div
            className="flex shrink-0 items-center justify-center gap-[3%]"
            style={{
              fontSize: fitted.text,
              height: fitted.textHeight,
              lineHeight: `${fitted.textHeight}px`,
            }}
          >
            {editable && (
              <button
                type="button"
                aria-label={`Tirar 1 de ${f.label}`}
                onClick={() => set({ value: current - 1 })}
                className="hover:bg-ink/10 rounded-full"
              >
                <Minus style={{ width: icon, height: icon }} />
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
                <Plus style={{ width: icon, height: icon }} />
              </button>
            )}
          </div>
          <div className="bg-ink/15 h-[8%] min-h-1 shrink-0 overflow-hidden rounded-full">
            <div
              className="h-full rounded-full"
              style={{ width: `${pct * 100}%`, background: f.color ?? BAR_COLOR }}
            />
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
          {labelEl('mr-1 shrink')}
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
      const fitted = stack(fit(f, text, f.h * scale * 0.6))
      return (
        <div className="border-ink/40 flex h-full flex-col justify-end border-b">
          {labelEl('', fitted)}
          <select
            aria-label={f.label || f.key}
            disabled={!editable}
            value={index}
            onChange={(e) => handlers.onChange(Number(e.target.value))}
            className={cn(
              inputClass,
              'shrink-0 cursor-pointer appearance-none disabled:cursor-default',
            )}
            style={{
              fontSize: fitted.text,
              height: fitted.textHeight,
              lineHeight: `${fitted.textHeight}px`,
              textAlign: align,
            }}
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
      if (f.dynamic) {
        return (
          <div className="border-ink/40 flex h-full flex-col rounded-sm border px-[1.5%] py-[1%]">
            {labelEl()}
            <DynamicTable
              field={f}
              value={value}
              fontSize={text * 0.9}
              headSize={label}
              align={align}
              editable={editable}
              preview={preview}
              inputClass={inputClass}
              handlers={handlers}
            />
          </div>
        )
      }
      if (f.items) {
        return (
          <div className="border-ink/40 flex h-full flex-col rounded-sm border px-[1.5%] py-[1%]">
            {labelEl()}
            <ListTable
              field={f}
              value={value}
              fontSize={text * 0.9}
              headSize={label}
              align={align}
              editable={editable}
              preview={preview}
              inputClass={inputClass}
              onChange={handlers.onChange}
            />
          </div>
        )
      }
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
        <RollMenu
          modes={rollable ? handlers.rollModes : undefined}
          onRoll={(mode) => roll(f.roll, mode)}
        >
          <button
            type="button"
            disabled={!rollable}
            onClick={() => roll(f.roll)}
            title={expr ? `Rolar ${expr}` : 'Rolagem inválida'}
            className="group enabled:hover:bg-ink/10 flex h-full w-full items-center gap-[2%] rounded-sm px-[1%] text-left disabled:cursor-default"
            style={{ fontSize: fit(f, text, f.h * scale * 0.62) }}
          >
            <Dices
              className="shrink-0 opacity-60 group-enabled:group-hover:opacity-100"
              style={{ width: '1em', height: '1em' }}
            />
            <span className="min-w-0 flex-1 truncate">{f.label}</span>
            <span className="shrink-0 font-semibold tabular-nums opacity-80">{rollHint(expr)}</span>
          </button>
        </RollMenu>
      )
    }

    case 'image': {
      const url = typeof value === 'string' && value ? value : null
      return (
        <ImageField
          label={f.label}
          url={url}
          editable={editable && !!handlers.onImage}
          onFile={async (file) => handlers.onImage?.(file)}
          scale={scale}
        />
      )
    }
  }
}

/** A small dice in the corner of a field that rolls it. */
function RollCorner({
  size,
  label,
  modes,
  onRoll,
}: {
  size: number
  label: string
  modes: FieldHandlers['rollModes']
  onRoll: (mode?: RollMode) => void
}) {
  return (
    <RollMenu modes={modes} onRoll={onRoll}>
      <button
        type="button"
        onClick={() => onRoll()}
        aria-label={`Rolar ${label}`}
        title={`Rolar ${label}`}
        className="hover:text-accent absolute top-0 right-0 rounded-sm opacity-60 hover:opacity-100"
        style={{ padding: size * 0.15 }}
      >
        <Dices style={{ width: size, height: size }} />
      </button>
    </RollMenu>
  )
}

const ROLL_MODES: Record<RollMode, { label: string; icon: typeof Dices }> = {
  self: { label: 'Rolagem oculta', icon: EyeOff },
  gm: { label: 'Rolagem para o Mestre', icon: Crown },
  public: { label: 'Rolagem pública', icon: Users },
}

/** Something that rolls when clicked: right click chooses who sees the result. */
function RollMenu({
  modes,
  onRoll,
  children,
}: {
  modes: FieldHandlers['rollModes']
  onRoll: (mode: RollMode) => void
  /** The button that rolls. */
  children: ReactNode
}) {
  if (!modes?.length) return children
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        {modes.map((mode) => {
          const { label, icon: Icon } = ROLL_MODES[mode]
          return (
            <ContextMenuItem key={mode} onSelect={() => onRoll(mode)}>
              <Icon /> {label}
            </ContextMenuItem>
          )
        })}
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * A field over a PDF page (ficha fiel): only what the player writes or
 * clicks, in the printed box, without labels or borders of its own.
 */
function BareFieldBody({
  field: f,
  value,
  numbers,
  scale,
  preview,
  handlers,
}: {
  field: SheetField
  value: FieldValue | undefined
  numbers: SheetNumbers
  scale: number
  preview: boolean
  handlers: FieldHandlers
}) {
  const box = f.h * scale
  const text = fit(f, baseMm(f, 1) * scale, box * 0.72)
  const align = f.align ?? (f.type === 'number' || f.type === 'attribute' ? 'center' : 'left')
  const editable = handlers.editable && !preview
  const input =
    'h-full w-full min-w-0 bg-transparent px-[3%] outline-none hover:bg-sky-500/5 focus:bg-sky-500/10 disabled:opacity-100'
  const roll = (template: string | undefined, mode?: RollMode) => {
    if (!template || !handlers.onRoll) return
    const expr = rollExpression(template, numbers)
    if (expr) handlers.onRoll(f.label, expr, mode)
  }
  const dice = Math.min(box * 0.7, 4 * scale)

  switch (f.type) {
    case 'title':
      return null

    case 'text':
      return (
        <input
          aria-label={f.label || f.key}
          className={input}
          style={{ fontSize: text, textAlign: align }}
          value={typeof value === 'string' ? value : ''}
          disabled={!editable}
          readOnly={preview}
          tabIndex={preview ? -1 : undefined}
          maxLength={500}
          onChange={(e) => handlers.onChange(e.target.value)}
        />
      )

    case 'longtext':
      return (
        <textarea
          aria-label={f.label || f.key}
          className={cn(input, 'resize-none py-[1%] leading-snug')}
          style={{ fontSize: fit(f, baseMm(f, 0.9) * scale * 0.9, box) }}
          value={typeof value === 'string' ? value : ''}
          disabled={!editable}
          readOnly={preview}
          tabIndex={preview ? -1 : undefined}
          maxLength={5000}
          onChange={(e) => handlers.onChange(e.target.value)}
        />
      )

    case 'number':
    case 'attribute': {
      const computed = f.type === 'number' && isComputed(f)
      const n = computed ? numbers[f.key] : (asNumber(value) ?? f.default)
      const template = f.roll
      const rollable = !!template && !!handlers.onRoll && !preview
      if (computed || preview) {
        return (
          <RollMenu
            modes={rollable ? handlers.rollModes : undefined}
            onRoll={(mode) => roll(template, mode)}
          >
            <button
              type="button"
              disabled={!rollable}
              onClick={() => roll(template)}
              title={rollable ? `Rolar ${f.label}` : undefined}
              className="enabled:hover:bg-accent/15 flex h-full w-full items-center gap-[4%] px-[3%] font-semibold disabled:cursor-default"
              style={{ fontSize: text, justifyContent: alignFlex(align) }}
            >
              {n ?? ''}
              {rollable && <Dices className="opacity-50" style={{ width: dice, height: dice }} />}
            </button>
          </RollMenu>
        )
      }
      return (
        <div className="relative h-full w-full">
          <NumberInput
            label={f.label || f.key}
            value={n}
            disabled={!editable}
            className={cn(input, 'font-semibold')}
            style={{ fontSize: text, textAlign: align }}
            onCommit={(v) => handlers.onChange(v)}
          />
          {rollable && (
            <RollCorner
              size={dice * 0.6}
              label={f.label}
              modes={handlers.rollModes}
              onRoll={(mode) => roll(template, mode)}
            />
          )}
        </div>
      )
    }

    case 'resource': {
      const obj = resourceValue(value)
      const current = obj?.value ?? 0
      const max = f.max ? (numbers[`${f.key}_max`] ?? 0) : (obj?.max ?? 0)
      const set = (next: { value?: number; max?: number }) =>
        handlers.onChange({
          value: next.value ?? current,
          ...(f.max ? {} : { max: next.max ?? max }),
        })
      return (
        <div
          className="flex h-full items-center justify-center gap-[2%] font-semibold"
          style={{ fontSize: text }}
        >
          {preview ? (
            <span>{current}</span>
          ) : (
            <NumberInput
              label={`${f.label} atual`}
              value={current}
              disabled={!editable}
              className={cn(input, 'w-[45%] text-right')}
              onCommit={(v) => set({ value: v ?? 0 })}
            />
          )}
          <span className="opacity-50">/</span>
          {f.max || preview ? (
            <span className="w-[45%]">{max}</span>
          ) : (
            <NumberInput
              label={`${f.label} máximo`}
              value={max}
              disabled={!editable}
              className={cn(input, 'w-[45%]')}
              onCommit={(v) => set({ max: v ?? 0 })}
            />
          )}
        </div>
      )
    }

    case 'checkboxes': {
      const marks = Array.isArray(value) ? (value as boolean[]) : []
      return (
        <div className="flex h-full w-full">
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
              className="flex flex-1 items-center justify-center enabled:hover:bg-sky-500/10"
            >
              {marks[i] && (
                <span
                  className="bg-ink rounded-[1px]"
                  style={{ width: '62%', height: '62%', maxWidth: box * 0.62 }}
                />
              )}
            </button>
          ))}
        </div>
      )
    }

    case 'select': {
      const index = typeof value === 'number' ? value : 0
      return (
        <select
          aria-label={f.label || f.key}
          disabled={!editable}
          value={index}
          onChange={(e) => handlers.onChange(Number(e.target.value))}
          className={cn(input, 'cursor-pointer appearance-none disabled:cursor-default')}
          style={{ fontSize: text, textAlign: align }}
        >
          {f.options.map((o, i) => (
            <option key={i} value={i} className="bg-surface text-fg">
              {o.label}
            </option>
          ))}
        </select>
      )
    }

    case 'list': {
      if (f.dynamic) {
        return (
          <DynamicTable
            field={f}
            value={value}
            fontSize={fit(f, baseMm(f, 1) * scale, box)}
            align={align}
            editable={editable}
            preview={preview}
            inputClass={cn(input, 'h-auto')}
            bare
            handlers={handlers}
          />
        )
      }
      if (f.items) {
        const size = fit(f, text, (box / f.items.length) * 0.75)
        return (
          <ListTable
            field={f}
            value={value}
            fontSize={size}
            align={align}
            editable={editable}
            preview={preview}
            inputClass={input}
            bare
            onChange={handlers.onChange}
          />
        )
      }
      const rows = Array.isArray(value) ? (value as string[]) : []
      return (
        <div className="flex h-full flex-col">
          {Array.from({ length: f.rows }, (_, i) => (
            <input
              key={i}
              aria-label={`${f.label || f.key}, linha ${i + 1}`}
              className={cn(input, 'flex-1')}
              style={{ fontSize: fit(f, text, (box / f.rows) * 0.75) }}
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
      )
    }

    case 'roll': {
      const expr = rollExpression(f.roll, numbers)
      const rollable = !!handlers.onRoll && !preview && !!expr
      return (
        <RollMenu
          modes={rollable ? handlers.rollModes : undefined}
          onRoll={(mode) => roll(f.roll, mode)}
        >
          <button
            type="button"
            disabled={!rollable}
            onClick={() => roll(f.roll)}
            title={expr ? `Rolar ${expr}` : 'Rolagem inválida'}
            className="enabled:hover:bg-accent/15 flex h-full w-full items-center justify-end px-[2%] disabled:cursor-default"
          >
            <Dices className="opacity-50" style={{ width: dice, height: dice }} />
          </button>
        </RollMenu>
      )
    }

    case 'image': {
      const url = typeof value === 'string' && value ? value : null
      return (
        <ImageField
          label={f.label}
          url={url}
          editable={editable && !!handlers.onImage}
          onFile={async (file) => handlers.onImage?.(file)}
          scale={scale}
          bare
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
  bare = false,
}: {
  label: string
  url: string | null
  editable: boolean
  onFile: (file: File) => Promise<void>
  scale: number
  bare?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const send = async (file: File) => {
    setBusy(true)
    try {
      await onFile(file)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      disabled={!editable || busy}
      aria-busy={busy}
      onClick={() => input.current?.click()}
      className={cn(
        'enabled:hover:bg-ink/5 relative flex h-full w-full items-center justify-center overflow-hidden disabled:cursor-default',
        !bare && 'border-ink/50 rounded-md border-2 border-dashed',
      )}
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
      {busy && (
        <span className="bg-parchment/70 absolute inset-0 flex items-center justify-center">
          <Loader2 className="animate-spin" style={{ width: 6 * scale, height: 6 * scale }} />
        </span>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void send(file)
          e.target.value = ''
        }}
      />
    </button>
  )
}

const COLUMN_WIDTH: Record<ListColumn['type'], string> = {
  number: 'minmax(0,1fr)',
  select: 'minmax(0,1.5fr)',
  text: 'minmax(0,2fr)',
}

/** A list's named lines and their columns, with headings when it has any. */
function ListTable({
  field: f,
  value,
  fontSize,
  headSize = 0,
  align,
  editable,
  preview,
  inputClass,
  bare = false,
  onChange,
}: {
  field: Extract<SheetField, { type: 'list' }>
  value: FieldValue | undefined
  fontSize: number
  headSize?: number
  align: 'left' | 'center' | 'right'
  editable: boolean
  preview: boolean
  inputClass: string
  /** Over a PDF page, which already prints the names and headings. */
  bare?: boolean
  onChange: (value: FieldValue) => void
}) {
  const columns = listColumns(f)
  // The names printed on a PDF page do not move, so neither do their lines.
  const items = bare ? (f.items ?? []) : listItems(f)
  const widths = f.columns ? columns.map((c) => COLUMN_WIDTH[c.type]) : ['5ch']
  const row: CSSProperties = {
    display: 'grid',
    columnGap: '2%',
    alignItems: 'center',
    gridTemplateColumns: bare
      ? columns.map((c) => COLUMN_WIDTH[c.type]).join(' ')
      : ['minmax(0,2fr)', ...widths].join(' '),
  }
  // The one number of a list without columns sits at the right edge.
  const cellAlign = f.columns || bare ? align : 'right'
  const heads = [f.nameLabel ?? '', ...columns.map((c) => c.label)]
  return (
    <div className="flex min-h-0 flex-1 flex-col" style={{ fontSize, height: '100%' }}>
      {!bare && f.columns && (
        <TableHead
          heads={heads}
          style={{ ...row, fontSize: headSize, lineHeight: 1.6, textAlign: align }}
        />
      )}
      {items.map((item) => (
        <div
          key={item.key}
          className={cn(
            'min-h-0 flex-1 leading-tight',
            !bare && 'border-ink/25 border-b last:border-b-0',
          )}
          style={row}
        >
          {!bare && (
            <span className="truncate" style={{ textAlign: align }}>
              {item.label}
            </span>
          )}
          {columns.map((column) => (
            <CellInput
              key={column.key}
              column={column}
              label={[item.label || item.key, column.label].filter(Boolean).join(', ')}
              value={listCell(item, column, value)}
              disabled={!editable}
              preview={preview}
              className={cn(inputClass, column.type === 'number' && 'font-semibold')}
              style={{ textAlign: cellAlign }}
              onChange={(cell) => onChange(withCell(f, value, item, column, cell))}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

/** The headings over a list's columns; nothing when they are all empty. */
function TableHead({
  heads,
  className,
  style,
}: {
  heads: string[]
  className?: string
  style: CSSProperties
}) {
  if (!heads.some(Boolean)) return null
  return (
    <div className={cn('border-ink/50 shrink-0 border-b font-semibold', className)} style={style}>
      {heads.map((head, i) => (
        <span key={i} className="truncate">
          {head}
        </span>
      ))}
    </div>
  )
}

/**
 * A list whose lines the player adds: names and cells to fill in, and a “+”
 * under the last. In an inventory each line also has the item's picture, which
 * opens its description.
 */
function DynamicTable({
  field: f,
  value,
  fontSize,
  headSize = 0,
  align,
  editable,
  preview,
  inputClass,
  bare = false,
  handlers,
}: {
  field: Extract<SheetField, { type: 'list' }>
  value: FieldValue | undefined
  fontSize: number
  headSize?: number
  align: 'left' | 'center' | 'right'
  editable: boolean
  preview: boolean
  inputClass: string
  /** Over a PDF page, which already prints the headings. */
  bare?: boolean
  handlers: FieldHandlers
}) {
  const { onChange, onItemImage, onPickItem } = handlers
  const inventory = isInventory(f)
  const columns = listColumns(f)
  const rows = listRows(f, value)
  /** The order while someone types in the list, so that a line does not jump away from them. */
  const [held, setHeld] = useState<string[] | null>(null)
  /** The line just added, whose name gets the focus. */
  const [added, setAdded] = useState<string | null>(null)
  /** The item whose details are open. */
  const [details, setDetails] = useState<string | null>(null)
  const ordered = f.sorted ? sortedRows(rows) : rows
  const shown = held
    ? [
        ...held.flatMap((id) => rows.find((r) => r.id === id) ?? []),
        ...rows.filter((r) => !held.includes(r.id)),
      ]
    : ordered
  const grid: CSSProperties = {
    display: 'grid',
    columnGap: '2%',
    alignItems: 'center',
    gridTemplateColumns: [
      'minmax(0,2fr)',
      ...columns.map((c) => COLUMN_WIDTH[c.type]),
      ...(editable ? ['1.2em'] : []),
    ].join(' '),
  }
  const update = (id: string, patch: Partial<ListRow>) =>
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const setCell = (row: ListRow, column: ListColumn, cell: ListCell | null) => {
    const { [column.key]: _old, ...cells } = row.cells
    if (cell !== null) cells[column.key] = cell
    update(row.id, { cells })
  }
  const add = () => {
    const id = crypto.randomUUID()
    setAdded(id)
    onChange([
      ...rows,
      { id, name: '', cells: inventory && quantityColumn(f) ? { [QUANTITY_COLUMN]: 1 } : {} },
    ])
  }
  const remove = async (row: ListRow) => {
    const filled =
      row.name.trim() ||
      row.image ||
      row.note ||
      Object.entries(row.cells).some(([key, v]) => v && !(inventory && key === QUANTITY_COLUMN))
    if (
      filled &&
      !(await confirmAction({
        title: `Tirar “${row.name.trim() || 'linha sem nome'}”?`,
        description: 'O que está preenchido nesta linha some. Não dá para desfazer.',
        action: 'Tirar',
      }))
    )
      return
    onChange(rows.filter((r) => r.id !== row.id))
  }
  const open = inventory ? rows.find((r) => r.id === details) : undefined
  const table = (
    <div
      className="flex min-h-0 flex-1 flex-col"
      style={{ fontSize, height: '100%' }}
      onFocus={() => setHeld((h) => h ?? ordered.map((r) => r.id))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHeld(null)
      }}
    >
      {/* The headings and the “+” stay in view while the lines scroll between them. */}
      <div
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
        style={{ scrollPaddingBlock: `${headSize * 1.6 + 2}px 1.8em` }}
      >
        {!bare && (
          <TableHead
            heads={[f.nameLabel ?? '', ...columns.map((c) => c.label)]}
            className="bg-parchment sticky top-0 z-10"
            style={{ ...grid, fontSize: headSize, lineHeight: 1.6, textAlign: align }}
          />
        )}
        {shown.map((row, i) => {
          const name = row.name.trim() || `Linha ${i + 1}`
          return (
            <div
              key={row.id}
              className="group border-ink/25 border-b"
              style={{ ...grid, lineHeight: inventory ? 2.2 : 1.7 }}
            >
              <div className="flex min-w-0 items-center" style={{ gap: '0.4em' }}>
                {inventory && (
                  <button
                    type="button"
                    aria-label={`Detalhes de ${name}`}
                    title={row.note || 'Ver detalhes'}
                    onClick={() => setDetails(row.id)}
                    className="shrink-0 rounded-[0.35em] hover:brightness-110"
                  >
                    <ItemPicture
                      url={row.image}
                      name={row.name}
                      className="rounded-[0.35em]"
                      style={{ width: '1.9em', height: '1.9em' }}
                    />
                  </button>
                )}
                <input
                  aria-label={`Nome da linha ${i + 1}`}
                  autoFocus={row.id === added}
                  value={row.name}
                  disabled={!editable}
                  maxLength={LIST_NAME_MAX}
                  className={inputClass}
                  style={{ textAlign: align }}
                  onChange={(e) => update(row.id, { name: e.target.value })}
                />
              </div>
              {columns.map((column) => (
                <CellInput
                  key={column.key}
                  column={column}
                  label={[name, column.label].filter(Boolean).join(', ')}
                  value={rowCell(row, column)}
                  disabled={!editable}
                  preview={preview}
                  className={cn(inputClass, column.type === 'number' && 'font-semibold')}
                  style={{ textAlign: align }}
                  onChange={(cell) => setCell(row, column, cell)}
                />
              ))}
              {editable && (
                <button
                  type="button"
                  aria-label={`Tirar ${name}`}
                  title={`Tirar ${name}`}
                  onClick={() => void remove(row)}
                  className="hover:bg-ink/10 flex items-center justify-center rounded-full opacity-30 group-hover:opacity-80 focus-visible:opacity-100"
                >
                  <Minus style={{ width: '1em', height: '1em' }} />
                </button>
              )}
            </div>
          )
        })}
        {(editable || preview) && rows.length < rowsMax(f) && (
          <div
            className={cn('sticky bottom-0 z-10 flex w-full', bare ? 'bg-white' : 'bg-parchment')}
            style={{ height: '1.7em' }}
          >
            <button
              type="button"
              aria-label={`Adicionar linha em ${f.label || f.key}`}
              title={inventory ? 'Escrever um item' : 'Adicionar linha'}
              disabled={!editable}
              onClick={add}
              className="enabled:hover:bg-ink/10 flex flex-1 items-center justify-center self-stretch rounded-sm"
            >
              <Plus className="opacity-70" style={{ width: '1.1em', height: '1.1em' }} />
            </button>
            {inventory && editable && onPickItem && (
              <button
                type="button"
                title="Escolher um dos seus itens"
                onClick={onPickItem}
                className="hover:bg-ink/10 flex flex-1 items-center justify-center self-stretch truncate rounded-sm font-semibold opacity-80"
                style={{ gap: '0.4em' }}
              >
                <Backpack className="shrink-0" style={{ width: '1.1em', height: '1.1em' }} />
                <span className="truncate">Adicionar item</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
  return (
    <>
      {table}
      {open && (
        <ItemFormDialog
          title={editable ? 'Detalhes do item' : open.name || 'Item'}
          item={{ name: open.name, note: open.note ?? '', imageUrl: open.image ?? null }}
          readOnly={!editable}
          onImage={onItemImage}
          onSave={({ name, note, imageUrl }) =>
            update(open.id, { name, note: note || undefined, image: imageUrl ?? undefined })
          }
          onClose={() => setDetails(null)}
        />
      )}
    </>
  )
}

/** One cell of a list, by its column's type. Emptying a number goes back to the starting one. */
function CellInput({
  column,
  label,
  value,
  disabled,
  preview,
  className,
  style,
  onChange,
}: {
  column: ListColumn
  label: string
  value: ListCell
  disabled: boolean
  preview: boolean
  className: string
  style: CSSProperties
  onChange: (cell: ListCell | null) => void
}) {
  if (preview)
    return (
      <span className={cn(className, 'h-auto truncate')} style={style}>
        {column.type === 'select' ? column.options[Number(value)]?.label : value}
      </span>
    )
  if (column.type === 'number')
    return (
      <NumberInput
        label={label}
        value={Number(value)}
        disabled={disabled}
        className={className}
        style={style}
        onCommit={onChange}
      />
    )
  if (column.type === 'text')
    return (
      <input
        aria-label={label}
        value={value}
        disabled={disabled}
        maxLength={LIST_TEXT_MAX}
        className={className}
        style={style}
        onChange={(e) => onChange(e.target.value)}
      />
    )
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      className={cn(className, 'cursor-pointer appearance-none disabled:cursor-default')}
      style={style}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {column.options.map((o, i) => (
        <option key={i} value={i} className="bg-surface text-fg">
          {o.label}
        </option>
      ))}
    </select>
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
