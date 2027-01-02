import { slugKey } from '@share/shared/sheet-import'
import { FormulaError, formulaRefs, parseFormula } from '@share/shared/sheet-formula'
import {
  cellDefault,
  evaluateSheet,
  FIELD_LABEL,
  FIELD_TYPES,
  fieldKeys,
  initialData,
  isInventory,
  KEY_PATTERN,
  layoutProblem,
  LIST_COLUMNS_MAX,
  LIST_ROWS_MAX,
  LIST_TEXT_MAX,
  listColumns,
  QUANTITY_COLUMN,
  rowsMax,
  SHEET_FIELDS_MAX,
  SHEET_PAGES_MAX,
  SHEET_SIZES,
  SHEET_TEXT_PX,
  rollProblem,
  sheetLayoutSchema,
  type CharacterData,
  type FieldType,
  type FieldValue,
  type ListCell,
  type ListColumn,
  type ListItem,
  type SelectOption,
  type SheetField,
  type SheetLayout,
  type SheetTemplate,
} from '@share/shared/sheet'
import {
  AlertTriangle,
  ArrowLeft,
  Copy,
  Eye,
  Loader2,
  Minus,
  Plus,
  Redo2,
  Save,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { toast } from 'sonner'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { Field, Input, Select, Switch } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { useNav } from '@/stores/nav'
import { useSheets } from '@/stores/sheets'
import {
  clamp,
  copyField,
  freeKey,
  keyFromLabel,
  moveFields,
  newColumn,
  newItems,
  replaceColumn,
  withDefault,
} from './arrange'
import { isFaithful, useSheetBackgrounds } from './backgrounds'
import { sheetImage } from './sheet-image'
import { BAR_COLOR, boxStyle, FieldBody, SheetPaper, textPx } from './sheet-view'

/** What the palette offers: the field types, and the list that is an inventory. */
type PaletteType = FieldType | 'inventory'
const PALETTE: PaletteType[] = FIELD_TYPES.flatMap((t) => (t === 'list' ? [t, 'inventory'] : [t]))
const LABEL: Record<PaletteType, string> = { ...FIELD_LABEL, inventory: 'Inventário' }

/** What each type is for, in the palette. */
const HINT: Record<PaletteType, string> = {
  title: 'Cabeçalho de seção',
  text: 'Uma linha: nome, classe…',
  longtext: 'Parágrafos: história, notas',
  number: 'Valor ou fórmula',
  attribute: 'Valor, modificador e rolagem',
  resource: 'Vida, mana: atual / máximo',
  checkboxes: 'Treino, testes contra morte',
  select: 'Uma opção de uma lista',
  list: 'Linhas: ataques, magias',
  inventory: 'Itens com imagem e quantidade',
  roll: 'Rola dados com a ficha',
  image: 'Retrato',
}
const GLYPH: Record<PaletteType, string> = {
  title: 'T',
  text: 'Aa',
  longtext: '¶',
  number: '12',
  attribute: '±',
  resource: '♥',
  checkboxes: '☐',
  select: '▾',
  list: '≡',
  inventory: '▤',
  roll: 'd20',
  image: '▣',
}

/** A new field of a type, `w` × `h` mm, centred on (cx, cy). */
function newField(
  type: PaletteType,
  key: string,
  page: number,
  cx: number,
  cy: number,
): SheetField {
  const size: Record<PaletteType, [number, number]> = {
    title: [80, 7],
    text: [60, 11],
    longtext: [90, 40],
    number: [20, 13],
    attribute: [26, 26],
    resource: [60, 16],
    checkboxes: [30, 6],
    select: [40, 11],
    list: [90, 30],
    inventory: [90, 60],
    roll: [60, 7],
    image: [35, 35],
  }
  const [w, h] = size[type]
  const base = {
    // Not the key: a renamed field frees its key for the next one, but keeps its id.
    id: crypto.randomUUID(),
    key,
    label: type === 'roll' ? 'Rolagem' : LABEL[type],
    page,
    x: Math.max(0, Math.round(cx - w / 2)),
    y: Math.max(0, Math.round(cy - h / 2)),
    w,
    h,
    editableBy: 'owner' as const,
  }
  switch (type) {
    case 'checkboxes':
      return { ...base, type, count: 3 }
    case 'select':
      return { ...base, type, options: [{ label: 'Opção 1' }, { label: 'Opção 2' }] }
    case 'list':
      return { ...base, type, rows: 4 }
    case 'inventory':
      return {
        ...base,
        type: 'list',
        rows: 4,
        dynamic: true,
        inventory: true,
        nameLabel: 'Item',
        columns: [{ key: QUANTITY_COLUMN, label: 'Qtd', type: 'number' }],
      }
    case 'roll':
      return { ...base, type, roll: '1d20' }
    case 'number':
    case 'attribute':
      return { ...base, type, align: 'center' }
    case 'title':
      return { ...base, type, size: 'md' }
    default:
      return { ...base, type } as SheetField
  }
}

type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const HANDLES: Exclude<Handle, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const HANDLE_POS: Record<Exclude<Handle, 'move'>, string> = {
  nw: '-left-1 -top-1 cursor-nwse-resize',
  n: 'left-1/2 -top-1 -translate-x-1/2 cursor-ns-resize',
  ne: '-right-1 -top-1 cursor-nesw-resize',
  e: '-right-1 top-1/2 -translate-y-1/2 cursor-ew-resize',
  se: '-right-1 -bottom-1 cursor-nwse-resize',
  s: 'left-1/2 -bottom-1 -translate-x-1/2 cursor-ns-resize',
  sw: '-left-1 -bottom-1 cursor-nesw-resize',
  w: '-left-1 top-1/2 -translate-y-1/2 cursor-ew-resize',
}

const HISTORY_MAX = 60

/**
 * The sheet editor (B13): a palette to drag fields onto a printed page, the
 * page itself (move with the mouse or arrows, resize by the handles, Shift +
 * click for several fields), and the selected field's properties. Saving makes
 * a new version; publishing sends it to the mesa's players.
 */
export function SheetEditorScreen({
  templateId,
  channelId,
}: {
  templateId: string
  channelId: string
}) {
  const [template, setTemplate] = useState<SheetTemplate | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    sheetApi
      .template(templateId)
      .then(setTemplate)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Não deu para abrir a ficha.'),
      )
  }, [templateId])

  if (!template) {
    return (
      <div className="flex h-full flex-col">
        <TitleBar>
          <BackButton />
        </TitleBar>
        <div className="text-muted flex flex-1 items-center justify-center text-sm">
          {error ?? <Loader2 className="text-accent size-6 animate-spin" />}
        </div>
      </div>
    )
  }
  return <Editor template={template} channelId={channelId} onSaved={setTemplate} />
}

function BackButton({ onBack }: { onBack?: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack ?? (() => useNav.getState().back())}
      className="no-drag text-muted hover:bg-surface-2 hover:text-fg flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold whitespace-nowrap"
    >
      <ArrowLeft className="size-4" /> Voltar à mesa
    </button>
  )
}

function Editor({
  template,
  channelId,
  onSaved,
}: {
  template: SheetTemplate
  channelId: string
  onSaved: (t: SheetTemplate) => void
}) {
  const [history, setHistory] = useState<{
    past: SheetLayout[]
    present: SheetLayout
    future: SheetLayout[]
  }>({ past: [], present: template.layout, future: [] })
  const layout = history.present
  const [name, setName] = useState(template.name)
  // An imported sheet: its PDF pages behind the fields (bare fields for a ficha fiel).
  const backgrounds = useSheetBackgrounds(template)
  const faithful = isFaithful(template)
  const [saved, setSaved] = useState<{ layout: SheetLayout; name: string }>({
    layout: template.layout,
    name: template.name,
  })
  const [selected, setSelected] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(3)
  const [snap, setSnap] = useState(true)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const lastPush = useRef(0)
  const dirty = layout !== saved.layout || name !== saved.name

  /**
   * Changes the layout; `group` merges quick successive edits into one undo
   * step, `'always'` merges however long ago the last one was (a drag).
   */
  const setLayout = useCallback(
    (next: SheetLayout | ((l: SheetLayout) => SheetLayout), group: boolean | 'always' = false) => {
      const now = Date.now()
      const merge = group === 'always' || (group && now - lastPush.current < 800)
      lastPush.current = now
      setHistory((h) => {
        const value = typeof next === 'function' ? next(h.present) : next
        if (value === h.present) return h
        return {
          past: merge ? h.past : [...h.past, h.present].slice(-HISTORY_MAX),
          present: value,
          future: [],
        }
      })
    },
    [],
  )
  const undo = useCallback(
    () =>
      setHistory((h) =>
        h.past.length
          ? {
              past: h.past.slice(0, -1),
              present: h.past[h.past.length - 1]!,
              future: [h.present, ...h.future],
            }
          : h,
      ),
    [],
  )
  const redo = useCallback(
    () =>
      setHistory((h) =>
        h.future.length
          ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) }
          : h,
      ),
    [],
  )
  const past = history.past
  const future = history.future

  const selection = layout.fields.filter((f) => selected.includes(f.id))
  const selectedIds = selection.map((f) => f.id)
  /** The field being edited: only when it is the only one selected. */
  const field = selection.length === 1 ? selection[0]! : null
  /** The selection stays on the page in view, so nothing unseen moves or goes. */
  const goToPage = (p: number) => {
    if (p !== page) setSelected([])
    setPage(p)
  }
  const problem = useMemo(() => layoutProblem(layout), [layout])

  const updateField = useCallback(
    (id: string, patch: Partial<SheetField>, group = true) =>
      setLayout(
        (l) => ({
          ...l,
          fields: l.fields.map((f) => (f.id === id ? ({ ...f, ...patch } as SheetField) : f)),
        }),
        group,
      ),
    [setLayout],
  )
  const removeFields = useCallback(
    (ids: string[]) => {
      setLayout((l) => ({ ...l, fields: l.fields.filter((f) => !ids.includes(f.id)) }))
      setSelected([])
    },
    [setLayout],
  )
  const duplicate = useCallback(
    (id: string) => {
      const source = layout.fields.find((f) => f.id === id)
      if (!source || layout.fields.length >= SHEET_FIELDS_MAX) return
      const copy = copyField(layout, source)
      setLayout((l) => ({ ...l, fields: [...l.fields, copy] }))
      setSelected([copy.id])
    },
    [layout, setLayout],
  )
  const addField = (type: PaletteType, cx?: number, cy?: number) => {
    if (layout.fields.length >= SHEET_FIELDS_MAX) {
      toast.error(`Uma ficha tem até ${SHEET_FIELDS_MAX} campos.`)
      return
    }
    const f = newField(
      type,
      freeKey(layout, type === 'inventory' ? 'inventario' : type),
      page,
      cx ?? layout.size.w / 2,
      cy ?? layout.size.h / 3,
    )
    setLayout((l) => ({ ...l, fields: [...l.fields, f] }))
    setSelected([f.id])
  }

  const save = async (publish: boolean) => {
    const parsed = sheetLayoutSchema.safeParse(layout)
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? 'A ficha tem um problema.')
      return
    }
    setBusy(true)
    try {
      let t = template
      if (dirty || publish) {
        t = await sheetApi.saveTemplate(template.id, parsed.data, name.trim() || template.name)
        setSaved({ layout, name })
        onSaved(t)
      }
      if (publish) {
        const { sheets } = await sheetApi.setSheetState(channelId, template.id, 'published')
        useSheets.getState().setTableSheets(channelId, sheets)
        toast(`${t.name} publicada (v${t.version}). Os jogadores da mesa foram avisados.`)
      } else {
        toast(`Salvo · versão ${t.version}. Publique para os jogadores receberem.`)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  // Keyboard: arrows move, Shift 5 mm, Ctrl+D duplicates, Delete removes, Ctrl+Z/Y, Ctrl+S.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void save(false)
        return
      }
      if (typing || preview) return
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
        return
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
        return
      }
      if (!selection.length) return
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        if (field) duplicate(field.id)
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        removeFields(selectedIds)
      } else if (e.key === 'Escape') {
        setSelected([])
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault()
        const step = e.shiftKey ? 5 : 1
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
        const next = moveFields(layout, selectedIds, dx, dy)
        if (next !== layout) setLayout(next, true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const leave = () => {
    if (dirty && !window.confirm('Sair sem salvar? As mudanças desta ficha se perdem.')) return
    useNav.getState().back()
  }

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <BackButton onBack={leave} />
        <input
          aria-label="Nome da ficha"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          className="no-drag font-display hover:bg-surface-2 focus:bg-surface-2 w-48 min-w-0 rounded-md bg-transparent px-1.5 text-sm font-bold outline-none"
        />
        <span className="text-muted truncate text-xs">
          v{template.version} · {dirty ? 'alterações não salvas' : 'salvo'}
        </span>
        <div className="no-drag ml-auto flex items-center gap-1.5 pr-2">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Desfazer"
            disabled={!past.length}
            onClick={undo}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Refazer"
            disabled={!future.length}
            onClick={redo}
          >
            <Redo2 />
          </Button>
          <Button
            size="sm"
            variant={preview ? 'secondary' : 'ghost'}
            onClick={() => setPreview((p) => !p)}
          >
            <Eye /> Ver como jogador
          </Button>
          <Button size="sm" disabled={busy || !dirty || !!problem} onClick={() => void save(false)}>
            <Save /> Salvar
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !!problem}
            onClick={() => void save(true)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Publicar na mesa
          </Button>
        </div>
      </TitleBar>
      <div className="flex min-h-0 flex-1">
        {!preview && <Palette onAdd={(t) => addField(t)} />}
        <div className="flex min-w-0 flex-1 flex-col">
          <PageBar
            layout={layout}
            page={page}
            setPage={goToPage}
            zoom={zoom}
            setZoom={setZoom}
            snap={snap}
            setSnap={setSnap}
            preview={preview}
            onLayout={(l) => setLayout(l)}
          />
          {preview ? (
            <PreviewPages layout={layout} backgrounds={backgrounds} bare={faithful} />
          ) : (
            <Canvas
              background={backgrounds?.[page] ?? null}
              bare={faithful}
              layout={layout}
              page={page}
              scale={zoom}
              snap={snap}
              selected={selectedIds}
              onSelect={setSelected}
              onLayout={setLayout}
              onDrop={(type, x, y) => addField(type, x, y)}
            />
          )}
        </div>
        {!preview && (
          <aside className="border-border bg-surface flex w-80 shrink-0 flex-col overflow-y-auto border-l">
            {problem && (
              <p className="bg-danger/10 text-fg m-3 mb-0 flex gap-2 rounded-lg p-2.5 text-xs">
                <AlertTriangle className="text-danger size-4 shrink-0" />
                {problem}
              </p>
            )}
            {field ? (
              <Properties
                key={field.id}
                field={field}
                layout={layout}
                bare={faithful}
                onChange={(patch) => updateField(field.id, patch)}
                onDuplicate={() => duplicate(field.id)}
                onRemove={() => removeFields([field.id])}
              />
            ) : selection.length > 1 ? (
              <div className="text-muted flex flex-col gap-3 p-4 text-sm">
                <p className="text-fg font-semibold">{selection.length} campos selecionados</p>
                <p>Arraste um deles, ou use as setas, para mover todos juntos.</p>
                <p className="text-xs">
                  Shift + clique põe ou tira um campo da seleção. Esc desfaz a seleção.
                </p>
                <Button
                  size="sm"
                  variant="danger"
                  className="self-start"
                  onClick={() => removeFields(selectedIds)}
                >
                  <Trash2 /> Apagar {selection.length} campos
                </Button>
              </div>
            ) : (
              <div className="text-muted flex flex-col gap-3 p-4 text-sm">
                <p className="text-fg font-semibold">Nenhum campo selecionado</p>
                <p>
                  Arraste um tipo de campo da esquerda para a folha, ou clique num campo para
                  editá-lo.
                </p>
                <p className="text-xs">
                  Atalhos: Shift + clique seleciona vários, setas movem 1 mm, Shift + setas 5 mm,
                  Ctrl+D duplica, Delete apaga, Ctrl+Z desfaz, Ctrl+S salva.
                </p>
                <p className="text-xs">
                  Fórmulas usam as chaves dos campos: <code className="text-fg">10 + @des_mod</code>
                  , <code className="text-fg">mod(@for)</code>,{' '}
                  <code className="text-fg">floor(@nivel / 2)</code>. Rolagens trocam {'{…}'} pelo
                  valor: <code className="text-fg">1d20+{'{@des_mod}'}</code>.
                </p>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

const DRAG_TYPE = 'application/x-share-field'

function Palette({ onAdd }: { onAdd: (type: PaletteType) => void }) {
  return (
    <aside className="border-border bg-surface flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-r p-3">
      <p className="text-muted mb-1 text-[11px] font-semibold tracking-widest uppercase">
        Arraste para a folha
      </p>
      {PALETTE.map((type) => (
        <button
          key={type}
          type="button"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_TYPE, type)
            e.dataTransfer.effectAllowed = 'copy'
          }}
          onClick={() => onAdd(type)}
          className="hover:bg-surface-2 flex cursor-grab items-center gap-2.5 rounded-lg p-2 text-left active:cursor-grabbing"
          title="Arraste para a folha ou clique para pôr no meio"
        >
          <span className="bg-surface-2 text-accent flex size-8 shrink-0 items-center justify-center rounded-md text-xs font-bold">
            {GLYPH[type]}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{LABEL[type]}</span>
            <span className="text-muted block truncate text-[11px]">{HINT[type]}</span>
          </span>
        </button>
      ))}
    </aside>
  )
}

function PageBar({
  layout,
  page,
  setPage,
  zoom,
  setZoom,
  snap,
  setSnap,
  preview,
  onLayout,
}: {
  layout: SheetLayout
  page: number
  setPage: (p: number) => void
  zoom: number
  setZoom: (z: number) => void
  snap: boolean
  setSnap: (s: boolean) => void
  preview: boolean
  onLayout: (l: SheetLayout) => void
}) {
  const landscape = layout.size.w > layout.size.h
  const sizeId =
    (Object.entries(SHEET_SIZES).find(
      ([, s]) =>
        Math.min(s.w, s.h) === Math.min(layout.size.w, layout.size.h) &&
        Math.max(s.w, s.h) === Math.max(layout.size.w, layout.size.h),
    )?.[0] as keyof typeof SHEET_SIZES | undefined) ?? 'a4'
  const setSize = (id: keyof typeof SHEET_SIZES, wide: boolean) => {
    const s = SHEET_SIZES[id]
    onLayout({ ...layout, size: wide ? { w: s.h, h: s.w } : { w: s.w, h: s.h } })
  }
  const emptyPage = !layout.fields.some((f) => f.page === page)
  return (
    <div className="border-border flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
      {!preview && (
        <div className="flex items-center gap-1" role="tablist" aria-label="Páginas">
          {Array.from({ length: layout.pages }, (_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={page === i}
              onClick={() => setPage(i)}
              className={cn(
                'h-7 rounded-lg px-2.5 text-xs font-medium',
                page === i ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2',
              )}
            >
              Página {i + 1}
            </button>
          ))}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Nova página"
            disabled={layout.pages >= SHEET_PAGES_MAX}
            onClick={() => {
              onLayout({ ...layout, pages: layout.pages + 1 })
              setPage(layout.pages)
            }}
          >
            <Plus />
          </Button>
          {layout.pages > 1 && page === layout.pages - 1 && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Tirar esta página"
              title={emptyPage ? 'Tirar esta página' : 'Tire os campos desta página antes'}
              disabled={!emptyPage}
              onClick={() => {
                onLayout({ ...layout, pages: layout.pages - 1 })
                setPage(layout.pages - 2)
              }}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      )}
      <div className="w-40">
        <Select
          aria-label="Tamanho da folha"
          value={sizeId}
          onValueChange={(id) => setSize(id as keyof typeof SHEET_SIZES, landscape)}
          options={Object.entries(SHEET_SIZES).map(([id, s]) => ({
            value: id,
            label: `${s.label} · ${s.w} × ${s.h} mm`,
          }))}
          className="h-8 text-xs"
        />
      </div>
      <label className="text-muted flex items-center gap-1.5 text-xs">
        <Switch checked={landscape} onCheckedChange={(v) => setSize(sizeId, v)} /> Paisagem
      </label>
      {!preview && (
        <label className="text-muted flex items-center gap-1.5 text-xs">
          <Switch checked={snap} onCheckedChange={setSnap} /> Grade 5 mm
        </label>
      )}
      {!preview && (
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Diminuir"
            onClick={() => setZoom(Math.max(1.5, zoom - 0.5))}
          >
            <Minus />
          </Button>
          <span className="text-muted w-10 text-center text-xs tabular-nums">
            {Math.round((zoom / 3.78) * 100)}%
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Aumentar"
            onClick={() => setZoom(Math.min(6, zoom + 0.5))}
          >
            <Plus />
          </Button>
        </div>
      )}
    </div>
  )
}

function Canvas({
  background,
  bare,
  layout,
  page,
  scale,
  snap,
  selected,
  onSelect,
  onLayout,
  onDrop,
}: {
  /** The imported PDF's page, behind the fields. */
  background: string | null
  bare: boolean
  layout: SheetLayout
  page: number
  scale: number
  snap: boolean
  selected: string[]
  onSelect: (ids: string[]) => void
  onLayout: (layout: SheetLayout, group?: 'always') => void
  onDrop: (type: PaletteType, x: number, y: number) => void
}) {
  const paper = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    /** The field under the pointer; `ids` are all that move with it. */
    id: string
    ids: string[]
    handle: Handle
    x0: number
    y0: number
    rect: { x: number; y: number; w: number; h: number }
    /** Something changed since the press (if not, it was a click). */
    changed: boolean
  } | null>(null)
  const [ghost, setGhost] = useState<string | null>(null)
  const sample = useMemo(() => initialData(layout), [layout])
  const numbers = useMemo(() => evaluateSheet(layout, sample, 'zero'), [layout, sample])
  const round = (v: number) => (snap ? Math.round(v / 5) * 5 : Math.round(v * 2) / 2)

  const start = (e: PointerEvent, f: SheetField, handle: Handle) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    let ids = [f.id]
    if (handle === 'move') {
      const on = selected.includes(f.id)
      if (e.shiftKey) ids = on ? selected.filter((id) => id !== f.id) : [...selected, f.id]
      else if (on) ids = selected
      onSelect(ids)
      if (!ids.includes(f.id)) return
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = {
      id: f.id,
      ids,
      handle,
      x0: e.clientX,
      y0: e.clientY,
      rect: { x: f.x, y: f.y, w: f.w, h: f.h },
      changed: false,
    }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x0) / scale
    const dy = (e.clientY - d.y0) / scale
    if (!d.changed && Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) return
    const now = layout.fields.find((f) => f.id === d.id)
    if (!now) return
    let { x, y, w, h } = d.rect
    let next = layout
    const W = layout.size.w
    const H = layout.size.h
    if (d.handle === 'move') {
      // The grid is for the field under the pointer; the others keep their distance to it.
      next = moveFields(layout, d.ids, round(x + dx) - now.x, round(y + dy) - now.y)
    } else {
      if (d.handle.includes('e')) w = clamp(round(x + w + dx) - x, 3, W - x)
      if (d.handle.includes('s')) h = clamp(round(y + h + dy) - y, 3, H - y)
      if (d.handle.includes('w')) {
        const nx = clamp(round(x + dx), 0, x + w - 3)
        w = w + (x - nx)
        x = nx
      }
      if (d.handle.includes('n')) {
        const ny = clamp(round(y + dy), 0, y + h - 3)
        h = h + (y - ny)
        y = ny
      }
      if (x !== now.x || y !== now.y || w !== now.w || h !== now.h)
        next = {
          ...layout,
          fields: layout.fields.map((f) => (f.id === d.id ? { ...f, x, y, w, h } : f)),
        }
    }
    if (next === layout) return
    // The first change of a drag is its own undo step; the rest merge into it.
    onLayout(next, d.changed ? 'always' : undefined)
    d.changed = true
  }
  const end = (e: PointerEvent) => {
    const d = drag.current
    drag.current = null
    // A plain click on one of several selected fields leaves only that one.
    if (d && !d.changed && d.ids.length > 1 && !e.shiftKey && e.type === 'pointerup')
      onSelect([d.id])
  }

  return (
    <div
      className="bg-bg min-h-0 flex-1 overflow-auto"
      onPointerDown={(e) => {
        if (!e.shiftKey) onSelect([])
      }}
    >
      <div className="flex min-w-max justify-center p-10">
        <SheetPaper
          ref={paper}
          size={layout.size}
          scale={scale}
          background={background}
          backgroundOpacity={0.75}
          aria-label={`Página ${page + 1}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(DRAG_TYPE)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(e) => {
            const type = e.dataTransfer.getData(DRAG_TYPE) as PaletteType
            if (!type || !paper.current) return
            e.preventDefault()
            const r = paper.current.getBoundingClientRect()
            onDrop(type, round((e.clientX - r.left) / scale), round((e.clientY - r.top) / scale))
            setGhost(null)
          }}
          style={
            snap
              ? {
                  backgroundImage:
                    'linear-gradient(to right, rgba(42,30,16,0.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(42,30,16,0.07) 1px, transparent 1px)',
                  backgroundSize: `${5 * scale}px ${5 * scale}px`,
                }
              : undefined
          }
        >
          {layout.fields
            .filter((f) => f.page === page)
            .map((f) => {
              const on = selected.includes(f.id)
              const alone = on && selected.length === 1
              return (
                <div
                  key={f.id}
                  style={boxStyle(f, scale)}
                  onPointerDown={(e) => start(e, f, 'move')}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onMouseEnter={() => setGhost(f.id)}
                  onMouseLeave={() => setGhost(null)}
                  className={cn(
                    'cursor-move select-none',
                    on
                      ? 'outline-accent z-10 outline-2 outline-offset-1'
                      : ghost === f.id
                        ? 'outline-accent/50 outline-1 outline-dashed'
                        : 'outline-ink/10 outline-1 outline-dashed',
                  )}
                >
                  <div className="pointer-events-none h-full">
                    <FieldBody
                      field={f}
                      value={sample[f.key] as FieldValue | undefined}
                      numbers={numbers}
                      scale={scale}
                      preview
                      bare={bare}
                      handlers={{ editable: false, onChange: () => undefined }}
                    />
                  </div>
                  {alone &&
                    HANDLES.map((h) => (
                      <span
                        key={h}
                        onPointerDown={(e) => start(e, f, h)}
                        onPointerMove={move}
                        onPointerUp={end}
                        onPointerCancel={end}
                        className={cn(
                          'bg-accent border-parchment absolute size-2.5 rounded-sm border',
                          HANDLE_POS[h],
                        )}
                      />
                    ))}
                  {alone && (
                    <span className="bg-accent text-accent-fg pointer-events-none absolute -top-5 left-0 rounded px-1 text-[10px] font-semibold whitespace-nowrap">
                      {f.w} × {f.h} mm · @{f.key}
                    </span>
                  )}
                </div>
              )
            })}
        </SheetPaper>
      </div>
    </div>
  )
}

/** "Ver como jogador": every page filled in with sample data the editor can try. */
function PreviewPages({
  layout,
  backgrounds,
  bare,
}: {
  layout: SheetLayout
  backgrounds: string[] | null
  bare: boolean
}) {
  const [data, setData] = useState<CharacterData>(() => initialData(layout))
  const numbers = useMemo(() => evaluateSheet(layout, data, 'zero'), [layout, data])
  /** Pictures tried here stay on this computer, until the preview closes. */
  const pictures = useRef<string[]>([])
  useEffect(
    () => () => {
      for (const url of pictures.current) URL.revokeObjectURL(url)
    },
    [],
  )
  const keep = async (file: File) => {
    const url = URL.createObjectURL(await sheetImage(file))
    pictures.current.push(url)
    return url
  }
  const tryImage = async (key: string, file: File) => {
    try {
      const url = await keep(file)
      setData((d) => ({ ...d, [key]: url }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para abrir a imagem.')
    }
  }
  return (
    <div className="bg-bg min-h-0 flex-1 overflow-auto">
      <p className="text-muted pt-4 text-center text-xs">
        Assim o jogador vê a folha. Experimente preencher: as contas mudam na hora. Nada aqui é
        salvo.
      </p>
      <div className="flex flex-col items-center gap-6 p-6">
        {Array.from({ length: layout.pages }, (_, page) => (
          <SheetPaper
            key={page}
            size={layout.size}
            scale={3.2}
            background={bare ? (backgrounds?.[page] ?? null) : null}
          >
            {layout.fields
              .filter((f) => f.page === page)
              .map((f) => (
                <div key={f.id} style={boxStyle(f, 3.2)}>
                  <FieldBody
                    field={f}
                    value={data[f.key]}
                    numbers={numbers}
                    scale={3.2}
                    bare={bare}
                    handlers={{
                      editable: true,
                      onImage: (file) => tryImage(f.key, file),
                      onItemImage: keep,
                      onChange: (v) =>
                        setData((d) => {
                          const next = { ...d }
                          if (v === null) delete next[f.key]
                          else next[f.key] = v
                          return next
                        }),
                      onRoll: (label, expr) =>
                        toast(`${label}: ${expr}`, {
                          description: 'Na ficha de um personagem, isso rola na mesa.',
                        }),
                    }}
                  />
                </div>
              ))}
          </SheetPaper>
        ))}
      </div>
    </div>
  )
}

/** A formula's error, or null. */
function formulaError(source: string | undefined, roll = false): string | null {
  if (!source?.trim()) return null
  if (roll) return rollProblem(source)
  try {
    parseFormula(source)
    return null
  } catch (e) {
    return e instanceof FormulaError ? e.message : 'Fórmula inválida'
  }
}

function Properties({
  field: f,
  layout,
  bare,
  onChange,
  onDuplicate,
  onRemove,
}: {
  field: SheetField
  layout: SheetLayout
  bare: boolean
  onChange: (patch: Partial<SheetField>) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  const [key, setKey] = useState(f.key)
  const keyTaken = key !== f.key && layout.fields.some((o) => fieldKeys(o).includes(key))
  const keyError = !KEY_PATTERN.test(key)
    ? 'Letras minúsculas, números e _ (começa com letra)'
    : keyTaken
      ? 'Outra campo já usa esta chave'
      : null
  const commitKey = () => {
    if (keyError || key === f.key) {
      setKey(f.key)
      return
    }
    onChange({ key })
  }
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v))

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">
          {LABEL[isInventory(f) ? 'inventory' : f.type]}
        </p>
        <Button size="icon-sm" variant="ghost" aria-label="Duplicar (Ctrl+D)" onClick={onDuplicate}>
          <Copy />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Apagar campo" onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      <Field label="Nome na folha">
        <Input
          value={f.label}
          maxLength={60}
          onChange={(e) => onChange({ label: e.target.value })}
        />
      </Field>
      {f.type !== 'title' && (
        <Field
          label="Chave"
          hint={
            keyError ??
            (f.type === 'list' && f.dynamic
              ? 'Nas fórmulas, cada coluna vale a soma das linhas (veja em Colunas).'
              : f.type === 'list' && f.items
                ? 'Nas fórmulas, use a chave de cada linha e coluna.'
                : `Nas fórmulas: @${f.key}${f.type === 'attribute' ? `, @${f.key}_mod` : f.type === 'resource' ? `, @${f.key}_max` : ''}`)
          }
        >
          <Input
            value={key}
            maxLength={32}
            aria-invalid={!!keyError}
            className={keyError ? 'border-danger' : undefined}
            onChange={(e) => setKey(e.target.value.toLowerCase())}
            onBlur={commitKey}
            onKeyDown={(e) => e.key === 'Enter' && commitKey()}
          />
        </Field>
      )}

      {f.type === 'number' && (
        <>
          <FormulaField
            label="Fórmula (deixa o campo calculado)"
            value={f.formula}
            placeholder="Ex.: 10 + @des_mod"
            onChange={(formula) => onChange({ formula: formula || undefined })}
          />
          <FormulaField
            label="Rolagem ao clicar (opcional)"
            value={f.roll}
            roll
            placeholder={`Ex.: 1d20+{@${f.key}}`}
            onChange={(roll) => onChange({ roll: roll || undefined })}
          />
          {!f.formula && (
            <Field label="Valor inicial">
              <Input
                inputMode="numeric"
                value={f.default ?? ''}
                onChange={(e) => onChange({ default: num(e.target.value) })}
              />
            </Field>
          )}
        </>
      )}
      {f.type === 'attribute' && (
        <>
          <FormulaField
            label="Modificador"
            value={f.mod}
            placeholder={`Ex.: mod(@${f.key})`}
            onChange={(mod) => onChange({ mod: mod || undefined })}
          />
          <FormulaField
            label="Rolagem ao clicar"
            value={f.roll}
            roll
            placeholder={`Ex.: 1d20+{@${f.key}_mod}`}
            onChange={(roll) => onChange({ roll: roll || undefined })}
          />
          <Field label="Valor inicial">
            <Input
              inputMode="numeric"
              value={f.default ?? ''}
              onChange={(e) => onChange({ default: num(e.target.value) })}
            />
          </Field>
        </>
      )}
      {f.type === 'resource' && (
        <>
          <FormulaField
            label="Máximo (fórmula)"
            value={f.max}
            placeholder="Vazio: o jogador escreve o máximo"
            onChange={(max) => onChange({ max: max || undefined })}
          />
          {f.max && (
            <Field label="Valor inicial" hint="Vale para personagens criados depois de publicar.">
              <Select
                value={f.startsEmpty ? 'empty' : 'full'}
                onValueChange={(v) => onChange({ startsEmpty: v === 'empty' || undefined })}
                options={[
                  { value: 'full', label: 'Cheio (igual ao máximo)' },
                  { value: 'empty', label: 'Zerado (começa em 0)' },
                ]}
              />
            </Field>
          )}
          <BarColor value={f.color} onChange={(color) => onChange({ color })} />
          <label className="flex items-center justify-between gap-3 text-sm">
            Aparece no assento da mesa
            <Switch
              checked={!!f.seat}
              onCheckedChange={(seat) => onChange({ seat: seat || undefined })}
            />
          </label>
          <p className="text-muted -mt-2 text-xs">Só o dono e o Mestre veem a barra.</p>
        </>
      )}
      {f.type === 'roll' && (
        <FormulaField
          label="Rolagem"
          value={f.roll}
          roll
          placeholder="Ex.: 1d20+{@des_mod + @prof}"
          onChange={(roll) => onChange({ roll })}
        />
      )}
      {f.type === 'text' && (
        <Field label="Texto inicial">
          <Input
            value={f.default ?? ''}
            maxLength={200}
            onChange={(e) => onChange({ default: e.target.value || undefined })}
          />
        </Field>
      )}
      {f.type === 'checkboxes' && (
        <Field label="Quantas caixinhas" hint="Nas fórmulas, conta as marcadas.">
          <Input
            inputMode="numeric"
            value={f.count}
            onChange={(e) =>
              onChange({ count: clamp(Math.round(Number(e.target.value) || 1), 1, 20) })
            }
          />
        </Field>
      )}
      {f.type === 'list' && <ListRows field={f} layout={layout} bare={bare} onChange={onChange} />}
      {f.type === 'select' && (
        <OptionsEditor options={f.options} onChange={(options) => onChange({ options })} />
      )}

      {f.type !== 'title' && f.type !== 'roll' && (
        <Field label="Quem preenche">
          <Select
            value={f.editableBy}
            onValueChange={(v) => onChange({ editableBy: v as 'owner' | 'mestre' })}
            options={[
              { value: 'owner', label: 'O jogador dono (e o Mestre)' },
              { value: 'mestre', label: 'Só o Mestre' },
            ]}
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Alinhamento">
          <Select
            value={f.align ?? 'left'}
            onValueChange={(v) => onChange({ align: v as 'left' | 'center' | 'right' })}
            options={[
              { value: 'left', label: 'Esquerda' },
              { value: 'center', label: 'Centro' },
              { value: 'right', label: 'Direita' },
            ]}
          />
        </Field>
        <TextSize value={textPx(f)} onChange={(size) => onChange({ size })} />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium">Posição e tamanho (mm)</p>
        <div className="grid grid-cols-4 gap-1.5">
          {(['x', 'y', 'w', 'h'] as const).map((k) => (
            <label key={k} className="flex flex-col gap-0.5">
              <span className="text-muted text-[10px] uppercase">
                {k === 'w' ? 'L' : k === 'h' ? 'A' : k}
              </span>
              <Input
                inputMode="decimal"
                className="h-8 px-2 text-xs"
                value={f[k]}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(',', '.'))
                  if (Number.isFinite(v))
                    onChange({ [k]: Math.max(k === 'w' || k === 'h' ? 3 : 0, v) })
                }}
              />
            </label>
          ))}
        </div>
        <p className="text-muted mt-1.5 text-xs">
          Página {f.page + 1} de {layout.pages}
        </p>
      </div>
    </div>
  )
}

function FormulaField({
  label,
  value,
  placeholder,
  roll = false,
  onChange,
}: {
  label: string
  value: string | undefined
  placeholder: string
  roll?: boolean
  onChange: (value: string) => void
}) {
  const error = formulaError(value, roll)
  return (
    <Field label={label} hint={error ? <span className="text-danger">{error}</span> : undefined}>
      <Input
        value={value ?? ''}
        maxLength={200}
        spellCheck={false}
        placeholder={placeholder}
        aria-invalid={!!error}
        className={cn('font-mono text-xs', error && 'border-danger')}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}

/** The text size in px: applied while typing when it is in range, put in range on leaving. */
function TextSize({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  const { min, max } = SHEET_TEXT_PX
  /** What is being typed; null when not editing (shows `value`). */
  const [typing, setTyping] = useState<string | null>(null)
  const commit = () => {
    const n = Math.round(Number(typing))
    if (typing?.trim() && Number.isFinite(n)) {
      const size = clamp(n, min, max)
      if (size !== value) onChange(size)
    }
    setTyping(null)
  }
  return (
    <Field label={`Letra (${min} a ${max} px)`}>
      <Input
        type="number"
        min={min}
        max={max}
        step={1}
        value={typing ?? value}
        onChange={(e) => {
          setTyping(e.target.value)
          const n = Number(e.target.value)
          if (Number.isInteger(n) && n >= min && n <= max) onChange(n)
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </Field>
  )
}

/** Offered for a resource's bar, besides the life bar's red and any other color. */
const BAR_COLORS = [
  { color: '#2f6fb0', label: 'Azul' },
  { color: '#3fa7c6', label: 'Ciano' },
  { color: '#4c8a3f', label: 'Verde' },
  { color: '#d08a1e', label: 'Âmbar' },
  { color: '#7a4fb0', label: 'Roxo' },
  { color: '#6b7280', label: 'Cinza' },
]

function BarColor({
  value,
  onChange,
}: {
  value: string | undefined
  onChange: (color: string | undefined) => void
}) {
  const other = !!value && !BAR_COLORS.some((c) => c.color === value)
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">Cor da barra</p>
      <div role="radiogroup" aria-label="Cor da barra" className="flex flex-wrap gap-2">
        {[{ color: undefined, label: 'Vermelho (padrão)' }, ...BAR_COLORS].map((c) => (
          <button
            key={c.label}
            type="button"
            role="radio"
            aria-checked={value === c.color}
            aria-label={c.label}
            title={c.label}
            onClick={() => onChange(c.color)}
            className={cn(
              'ring-offset-surface size-7 rounded-lg ring-offset-2 transition',
              value === c.color ? 'ring-accent ring-2' : 'hover:scale-110',
            )}
            style={{ background: c.color ?? BAR_COLOR }}
          />
        ))}
        <label
          title="Outra cor"
          className={cn(
            'ring-offset-surface relative size-7 cursor-pointer overflow-hidden rounded-lg ring-offset-2',
            other && 'ring-accent ring-2',
          )}
          style={{
            background: other
              ? value
              : 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
          }}
        >
          <input
            type="color"
            aria-label="Outra cor"
            value={value ?? BAR_COLOR}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
      </div>
    </div>
  )
}

type ListField = Extract<SheetField, { type: 'list' }>

/** Whether any formula or roll of the sheet refers to a key that passes the test. */
const refersTo = (layout: SheetLayout, test: (ref: string) => boolean) =>
  layout.fields.some((o) =>
    Object.values(o).some((v) => typeof v === 'string' && formulaRefs(v).some(test)),
  )

/** A list's lines: blank ones to write on, or named ones with columns. */
function ListRows({
  field: f,
  layout,
  bare,
  onChange,
}: {
  field: ListField
  layout: SheetLayout
  /** Over a PDF page, whose printed names fix the order of the lines. */
  bare: boolean
  onChange: (patch: Partial<ListField>) => void
}) {
  const { items, dynamic } = f
  const inventory = isInventory(f)
  const columns = listColumns(f)
  /** Changes the columns; the first time, the plain number gets its heading. */
  const setColumns = (next: ListColumn[], patch: Partial<ListField> = {}) =>
    onChange({ nameLabel: f.nameLabel ?? 'Nome', columns: next, ...patch })
  return (
    <>
      {inventory ? (
        <p className="text-muted text-xs">
          Cada linha é um item, com imagem, nome e descrição (até {rowsMax(f)}). O jogador adiciona
          e tira os dele, e você dá os da sua lista. A quantidade vai para a coluna de chave{' '}
          {QUANTITY_COLUMN}.
        </p>
      ) : (
        <label className="flex items-center justify-between gap-3 text-sm">
          Linhas com nome e colunas
          <Switch
            checked={!!items || !!dynamic}
            onCheckedChange={(on) =>
              onChange(
                on
                  ? {
                      items: newItems(layout, f.rows),
                      columns: [{ key: 'valor', label: 'Valor', type: 'number' }],
                      nameLabel: 'Nome',
                    }
                  : {
                      items: undefined,
                      dynamic: undefined,
                      columns: undefined,
                      nameLabel: undefined,
                      sorted: undefined,
                    },
              )
            }
          />
        </label>
      )}
      {items || dynamic ? (
        <>
          {!inventory && (
            <div>
              <label className="flex items-center justify-between gap-3 text-sm">
                O jogador adiciona as linhas
                <Switch
                  checked={!!dynamic}
                  onCheckedChange={(on) =>
                    onChange(
                      on
                        ? {
                            dynamic: true,
                            items: undefined,
                            // A list from before columns: its number gets a heading now.
                            columns: f.columns ?? columns.map((c) => ({ ...c, label: 'Valor' })),
                            nameLabel: f.nameLabel ?? 'Nome',
                          }
                        : { dynamic: undefined, items: newItems(layout, f.rows) },
                    )
                  }
                />
              </label>
              <p className="text-muted mt-1 text-xs">
                {dynamic
                  ? `A lista começa vazia, e um + abaixo da última linha adiciona outra (até ${LIST_ROWS_MAX}). O jogador dá os nomes e preenche as colunas.`
                  : 'Ligado, você define só as colunas. As linhas abaixo deixam de existir.'}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Colunas</p>
            {f.columns && (
              <Input
                aria-label="Título da coluna dos nomes"
                className="h-8 px-2 text-xs"
                value={f.nameLabel ?? ''}
                maxLength={60}
                placeholder="Título da coluna dos nomes"
                onChange={(e) => onChange({ nameLabel: e.target.value })}
              />
            )}
            {columns.map((column, i) => (
              <ColumnEditor
                key={i}
                column={column}
                n={i + 1}
                columns={columns}
                layout={layout}
                example={items?.[0]?.key ?? f.key}
                sum={!!dynamic}
                onChange={(next) =>
                  setColumns(
                    columns.map((c, j) => (j === i ? next : c)),
                    { items: items && replaceColumn(items, column, next) },
                  )
                }
                onRemove={() =>
                  setColumns(
                    columns.filter((_, j) => j !== i),
                    { items: items && replaceColumn(items, column, null) },
                  )
                }
              />
            ))}
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              disabled={columns.length >= LIST_COLUMNS_MAX}
              onClick={() =>
                setColumns([
                  // A list from before columns: its number gets a heading now.
                  ...(f.columns ?? columns.map((c) => ({ ...c, label: 'Valor' }))),
                  newColumn(columns),
                ])
              }
            >
              <Plus /> Coluna
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Linhas</p>
            {(!bare || dynamic) && (
              <label className="flex items-center justify-between gap-3 text-sm">
                Ordem alfabética
                <Switch
                  checked={!!f.sorted}
                  onCheckedChange={(on) => onChange({ sorted: on || undefined })}
                />
              </label>
            )}
            {!bare && !dynamic && f.sorted && (
              <p className="text-muted text-xs">
                Na folha, as linhas aparecem pelo nome. Aqui, ficam na ordem em que você as criou.
              </p>
            )}
            {items && (
              <p className="text-muted text-xs">
                Nome, chave e o que cada coluna tem no começo. O jogador muda só as colunas.
              </p>
            )}
            {items?.map((item, i) => (
              <ItemEditor
                key={i}
                item={item}
                n={i + 1}
                columns={columns}
                layout={layout}
                canRemove={items.length > 1}
                onChange={(next) => onChange({ items: items.map((o, j) => (j === i ? next : o)) })}
                onRemove={() => onChange({ items: items.filter((_, j) => j !== i) })}
              />
            ))}
            {items && (
              <Button
                size="sm"
                variant="ghost"
                className="self-start"
                disabled={items.length >= LIST_ROWS_MAX}
                onClick={() =>
                  onChange({ items: [...items, ...newItems(layout, 1, items.length + 1)] })
                }
              >
                <Plus /> Linha
              </Button>
            )}
          </div>
        </>
      ) : (
        <Field label="Linhas">
          <Input
            inputMode="numeric"
            value={f.rows}
            onChange={(e) =>
              onChange({
                rows: clamp(Math.round(Number(e.target.value) || 1), 1, LIST_ROWS_MAX),
              })
            }
          />
        </Field>
      )}
    </>
  )
}

/** A small key input: refuses bad and taken keys, and applies the key on leaving. */
function KeyInput({
  label,
  value,
  prefix,
  taken,
  onChange,
}: {
  label: string
  value: string
  prefix: string
  taken: (key: string) => boolean
  onChange: (key: string) => void
}) {
  /** What is being typed; null when not editing (shows `value`). */
  const [typing, setTyping] = useState<string | null>(null)
  const error =
    typing === null || typing === value
      ? null
      : !KEY_PATTERN.test(typing)
        ? 'Letras minúsculas, números e _ (começa com letra)'
        : taken(typing)
          ? 'Esta chave já está em uso'
          : null
  const commit = () => {
    if (typing !== null && !error && typing !== value) onChange(typing)
    setTyping(null)
  }
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-1">
        <span className="text-muted max-w-24 truncate font-mono text-xs">{prefix}</span>
        <Input
          aria-label={label}
          className={cn('h-8 min-w-0 flex-1 px-2 font-mono text-xs', error && 'border-danger')}
          value={typing ?? value}
          maxLength={32}
          spellCheck={false}
          aria-invalid={!!error}
          onChange={(e) => setTyping(e.target.value.toLowerCase())}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      </div>
      {error && <p className="text-danger mt-1 text-xs">{error}</p>}
    </div>
  )
}

/**
 * The name of a new line or column. The first name it gets also names its key
 * (`onFirstName`); later ones do not, since characters are saved by key.
 */
function NameInput({
  label,
  value,
  isNew,
  onChange,
  onFirstName,
}: {
  label: string
  value: string
  /** It still has the name and the key it was created with. */
  isNew: boolean
  onChange: (value: string) => void
  onFirstName: () => void
}) {
  const unnamed = useRef<string | null>(null)
  const commit = () => {
    if (unnamed.current === null || !value.trim() || value === unnamed.current) return
    unnamed.current = null
    onFirstName()
  }
  return (
    <Input
      aria-label={label}
      className="h-8 min-w-0 flex-1 px-2 text-xs"
      value={value}
      maxLength={60}
      onFocus={(e) => {
        unnamed.current = isNew ? value : null
        if (isNew) e.target.select()
      }}
      onChange={(e) => onChange(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

const COLUMN_TYPES = [
  { value: 'number', label: 'Número' },
  { value: 'text', label: 'Texto' },
  { value: 'select', label: 'Escolha' },
]

function ColumnEditor({
  column,
  n,
  columns,
  layout,
  example,
  sum,
  onChange,
  onRemove,
}: {
  column: ListColumn
  n: number
  columns: ListColumn[]
  layout: SheetLayout
  /** An item's key (or a dynamic list's), to show how formulas name a cell. */
  example: string
  /** Formulas see the sum of the column. */
  sum: boolean
  onChange: (column: ListColumn) => void
  onRemove: () => void
}) {
  const taken = (key: string) => columns.some((c) => c !== column && c.key === key)
  const retype = (type: string) => {
    const { key, label } = column
    if (type === 'select')
      onChange({ key, label, type, options: [{ label: 'Opção 1' }, { label: 'Opção 2' }] })
    else if (type === 'number' || type === 'text') onChange({ key, label, type })
  }
  return (
    <div className="border-border flex flex-col gap-1.5 rounded-lg border p-2">
      <div className="flex items-center gap-1.5">
        <NameInput
          label={`Nome da coluna ${n}`}
          value={column.label}
          isNew={/^Coluna \d+$/.test(column.label) && /^coluna_\d+$/.test(column.key)}
          onChange={(label) => onChange({ ...column, label })}
          onFirstName={() => {
            const key = slugKey(column.label)
            if (!taken(key) && !refersTo(layout, (ref) => ref.endsWith(`_${column.key}`)))
              onChange({ ...column, key })
          }}
        />
        <div className="w-28 shrink-0">
          <Select
            aria-label={`Tipo da coluna ${n}`}
            value={column.type}
            onValueChange={retype}
            options={COLUMN_TYPES}
            className="h-8 text-xs"
          />
        </div>
      </div>
      <div className="flex items-start gap-1.5">
        <KeyInput
          label={`Chave da coluna ${n}`}
          prefix={`@${example}_`}
          value={column.key}
          taken={taken}
          onChange={(key) => onChange({ ...column, key })}
        />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Tirar coluna ${n}`}
          disabled={columns.length <= 1}
          onClick={onRemove}
        >
          <Minus />
        </Button>
      </div>
      {sum && column.type !== 'text' && (
        <p className="text-muted text-xs">
          @{example}_{column.key} é a soma desta coluna em todas as linhas.
        </p>
      )}
      {column.type === 'text' && (
        <p className="text-muted text-xs">As fórmulas não leem colunas de texto.</p>
      )}
      {column.type === 'select' && (
        <OptionsEditor
          options={column.options}
          onChange={(options) => onChange({ ...column, options })}
        />
      )}
    </div>
  )
}

function ItemEditor({
  item,
  n,
  columns,
  layout,
  canRemove,
  onChange,
  onRemove,
}: {
  item: ListItem
  n: number
  columns: ListColumn[]
  layout: SheetLayout
  canRemove: boolean
  onChange: (item: ListItem) => void
  onRemove: () => void
}) {
  return (
    <div className="border-border flex flex-col gap-1.5 rounded-lg border p-2">
      <div className="flex items-center gap-1.5">
        <NameInput
          label={`Nome da linha ${n}`}
          value={item.label}
          isNew={/^Linha \d+$/.test(item.label) && /^linha_\d+$/.test(item.key)}
          onChange={(label) => onChange({ ...item, label })}
          onFirstName={() => {
            const mine = (ref: string) => ref === item.key || ref.startsWith(`${item.key}_`)
            if (!refersTo(layout, mine))
              onChange({ ...item, key: keyFromLabel(layout, item.label) })
          }}
        />
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Tirar linha ${n}`}
          disabled={!canRemove}
          onClick={onRemove}
        >
          <Minus />
        </Button>
      </div>
      <KeyInput
        label={`Chave da linha ${n}`}
        prefix="@"
        value={item.key}
        taken={(key) => layout.fields.some((o) => fieldKeys(o).includes(key))}
        onChange={(key) => onChange({ ...item, key })}
      />
      <div className="grid grid-cols-2 gap-1.5">
        {columns.map((column) => (
          <label key={column.key} className="flex min-w-0 flex-col gap-0.5">
            <span className="text-muted truncate text-[10px]">
              {column.label || 'Valor inicial'}
            </span>
            <DefaultInput
              column={column}
              label={`${column.label || 'Valor inicial'} da linha ${n}`}
              value={cellDefault(item, column)}
              onChange={(value) => onChange(withDefault(item, column.key, value))}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

/** What a line starts with in one column. */
function DefaultInput({
  column,
  label,
  value,
  onChange,
}: {
  column: ListColumn
  label: string
  value: ListCell
  onChange: (value: ListCell | undefined) => void
}) {
  /** The number being typed; null when not editing. */
  const [typing, setTyping] = useState<string | null>(null)
  if (column.type === 'select')
    return (
      <Select
        aria-label={label}
        value={String(value)}
        onValueChange={(v) => onChange(Number(v) || undefined)}
        options={column.options.map((o, i) => ({ value: String(i), label: o.label }))}
        className="h-8 text-xs"
      />
    )
  if (column.type === 'text')
    return (
      <Input
        aria-label={label}
        className="h-8 px-2 text-xs"
        value={value}
        maxLength={LIST_TEXT_MAX}
        onChange={(e) => onChange(e.target.value || undefined)}
      />
    )
  return (
    <Input
      aria-label={label}
      className="h-8 px-2 text-xs"
      inputMode="numeric"
      placeholder="0"
      value={typing ?? (value || '')}
      onChange={(e) => {
        const raw = e.target.value.replace(',', '.')
        setTyping(raw)
        if (raw.trim() === '') onChange(undefined)
        else if (/^-?\d+(\.\d+)?$/.test(raw.trim())) onChange(Number(raw))
      }}
      onBlur={() => setTyping(null)}
    />
  )
}

function OptionsEditor({
  options,
  onChange,
}: {
  options: SelectOption[]
  onChange: (options: SelectOption[]) => void
}) {
  const set = (i: number, patch: Partial<{ label: string; value?: number }>) =>
    onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)))
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium">Opções</p>
      <p className="text-muted text-xs">
        O número é o que as fórmulas veem (vazio: a posição, 0, 1, 2…).
      </p>
      {options.map((o, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <Input
            className="h-8 flex-1 text-xs"
            value={o.label}
            maxLength={40}
            onChange={(e) => set(i, { label: e.target.value })}
          />
          <Input
            className="h-8 w-14 px-2 text-xs"
            inputMode="numeric"
            placeholder={String(i)}
            value={o.value ?? ''}
            onChange={(e) =>
              set(i, { value: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
            }
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Tirar opção"
            disabled={options.length <= 1}
            onClick={() => onChange(options.filter((_, j) => j !== i))}
          >
            <Minus />
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        disabled={options.length >= 20}
        onClick={() => onChange([...options, { label: `Opção ${options.length + 1}` }])}
      >
        <Plus /> Opção
      </Button>
    </div>
  )
}
