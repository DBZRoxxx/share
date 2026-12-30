import {
  FIELD_LABEL,
  FIELD_TYPES,
  fieldFormulaProblem,
  KEY_PATTERN,
  layoutProblem,
  fieldKeys,
  sheetKeys,
  sheetLayoutSchema,
  type FieldType,
  type SheetField,
  type SheetLayout,
  type SheetTemplate,
} from '@share/shared/sheet'
import type { FieldReview, SheetReviewSave } from '@share/shared/sheet-import'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  EyeOff,
  Loader2,
  PencilRuler,
  RotateCcw,
  Send,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { Input, Select, Slider, Switch } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { useNav } from '@/stores/nav'
import { useSheets } from '@/stores/sheets'
import { useSheetBackgrounds } from './backgrounds'
import { SheetPaper } from './sheet-view'

/**
 * Revisar ficha importada (B15): the imported fields over the PDF page,
 * green when Claude was sure, orange when a person should look. Confirm,
 * rename, change the type or ignore each doubtful field, then open the
 * editor or publish. Everything is saved as you go.
 */
export function SheetReviewScreen({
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
  if (!template?.pdf) {
    return (
      <div className="flex h-full flex-col">
        <TitleBar>
          <BackButton />
        </TitleBar>
        <div className="text-muted flex flex-1 items-center justify-center text-sm">
          {error ??
            (template ? (
              'Esta ficha não veio de um PDF.'
            ) : (
              <Loader2 className="text-accent size-6 animate-spin" />
            ))}
        </div>
      </div>
    )
  }
  return <Review template={template} channelId={channelId} />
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

const SAVE_DELAY_MS = 900

function Review({ template, channelId }: { template: SheetTemplate; channelId: string }) {
  const pdf = template.pdf!
  const [layout, setLayout] = useState<SheetLayout>(template.layout)
  const [review, setReview] = useState<Record<string, FieldReview>>(pdf.review)
  const [ignored, setIgnored] = useState<SheetField[]>(pdf.ignored)
  const [background, setBackground] = useState(pdf.background)
  const [selected, setSelected] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const [opacity, setOpacity] = useState(0.85)
  const [showBg, setShowBg] = useState(true)
  const [onlyReview, setOnlyReview] = useState(false)
  const [scale, setScale] = useState(2.8)
  const [saving, setSaving] = useState<'idle' | 'pending' | 'saving' | 'error'>('idle')
  const [busy, setBusy] = useState(false)
  const backgrounds = useSheetBackgrounds(template)

  const statusOf = useCallback((id: string) => review[id]?.status ?? 'confirmed', [review])
  const toReview = layout.fields.filter((f) => statusOf(f.id) === 'review')
  const field = layout.fields.find((f) => f.id === selected) ?? null
  const problem = useMemo(() => layoutProblem(layout), [layout])

  // Saves a moment after the last change; the latest state wins.
  const latest = useRef({ layout, review, ignored, background })
  useEffect(() => {
    latest.current = { layout, review, ignored, background }
  }, [layout, review, ignored, background])
  const timer = useRef<number | null>(null)
  const first = useRef(true)
  const save = useCallback(async () => {
    const { layout: l, review: r, ignored: ig, background: bg } = latest.current
    const parsed = sheetLayoutSchema.safeParse(l)
    if (!parsed.success) {
      setSaving('error')
      return false
    }
    setSaving('saving')
    const body: SheetReviewSave = { review: r, ignored: ig, background: bg }
    try {
      await sheetApi.saveTemplate(template.id, parsed.data, undefined, body)
      setSaving('idle')
      return true
    } catch (e) {
      setSaving('error')
      toast.error(e instanceof Error ? e.message : 'Não deu para salvar a revisão.')
      return false
    }
  }, [template.id])
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    setSaving('pending')
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [layout, review, ignored, background, save])

  const flush = async () => {
    if (timer.current) window.clearTimeout(timer.current)
    return saving === 'idle' ? true : save()
  }

  const select = (id: string | null) => {
    setSelected(id)
    const f = layout.fields.find((x) => x.id === id)
    if (f) setPage(f.page)
  }
  const nextToReview = (after: string) => {
    const queue = layout.fields.filter((f) => f.id !== after && statusOf(f.id) === 'review')
    select(queue[0]?.id ?? null)
  }
  const update = (id: string, patch: Partial<SheetField>) =>
    setLayout((l) => ({
      ...l,
      fields: l.fields.map((f) => (f.id === id ? ({ ...f, ...patch } as SheetField) : f)),
    }))
  const replace = (next: SheetField) =>
    setLayout((l) => ({ ...l, fields: l.fields.map((f) => (f.id === next.id ? next : f)) }))
  const confirm = (id: string) => {
    setReview((r) => ({ ...r, [id]: { ...(r[id] ?? blankReview), status: 'confirmed' } }))
    nextToReview(id)
  }
  const ignore = (id: string) => {
    const f = layout.fields.find((x) => x.id === id)
    if (!f) return
    nextToReview(id)
    setLayout((l) => ({ ...l, fields: l.fields.filter((x) => x.id !== id) }))
    setIgnored((list) => [...list, f])
  }
  const restore = (id: string) => {
    const f = ignored.find((x) => x.id === id)
    if (!f) return
    const taken = new Set(layout.fields.flatMap(fieldKeys))
    const back = taken.has(f.key) ? { ...f, key: `${f.key}_r`.slice(0, 32) } : f
    setIgnored((list) => list.filter((x) => x.id !== id))
    setLayout((l) => ({ ...l, fields: [...l.fields, back] }))
    select(id)
  }

  const leave = async () => {
    await flush()
    void useSheets.getState().loadTableSheets(channelId)
    useNav.getState().back()
  }
  const openEditor = async () => {
    if (!(await flush())) return
    useNav.getState().openSheetEditor(template.id, channelId)
  }
  const publish = async () => {
    if (
      toReview.length &&
      !window.confirm(
        `Ainda há ${toReview.length} ${toReview.length === 1 ? 'campo' : 'campos'} para revisar. Publicar assim mesmo?`,
      )
    ) {
      return
    }
    setBusy(true)
    try {
      if (!(await flush())) return
      const { sheets } = await sheetApi.setSheetState(channelId, template.id, 'published')
      useSheets.getState().setTableSheets(channelId, sheets)
      toast(`${template.name} publicada. Os jogadores da mesa foram avisados.`)
      useNav.getState().back()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para publicar.')
    } finally {
      setBusy(false)
    }
  }

  const counts = {
    confirmed: layout.fields.length - toReview.length,
    review: toReview.length,
    ignored: ignored.length,
  }
  const shown = layout.fields.filter(
    (f) => f.page === page && (!onlyReview || statusOf(f.id) === 'review' || f.id === selected),
  )

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <BackButton onBack={() => void leave()} />
        <span className="font-display truncate text-sm font-bold">Revisar ficha importada</span>
        <span className="text-muted hidden truncate text-xs lg:inline">
          {pdf.fileName} · {layout.fields.length} campos · {pdf.system}
        </span>
        <span className="text-muted shrink-0 text-xs">
          {saving === 'saving' || saving === 'pending'
            ? 'salvando…'
            : saving === 'error'
              ? 'não salvo'
              : 'salvo'}
        </span>
        <div className="no-drag ml-auto flex items-center gap-1.5 pr-2">
          <Button size="sm" onClick={() => void openEditor()}>
            <PencilRuler /> Abrir no editor
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !!problem}
            onClick={() => void publish()}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Publicar na mesa
          </Button>
        </div>
      </TitleBar>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="border-border flex h-11 shrink-0 items-center gap-4 border-b px-4 text-xs">
            {layout.pages > 1 && (
              <div className="bg-surface-2 flex rounded-lg p-0.5">
                {Array.from({ length: layout.pages }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPage(i)}
                    className={cn(
                      'rounded-md px-2.5 py-1 font-medium',
                      page === i ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
                    )}
                  >
                    Página {i + 1}
                  </button>
                ))}
              </div>
            )}
            <div className="bg-surface-2 flex rounded-lg p-0.5">
              {(
                [
                  [false, 'Todos os campos'],
                  [true, 'Só os para revisar'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setOnlyReview(value)}
                  className={cn(
                    'rounded-md px-2.5 py-1 font-medium',
                    onlyReview === value ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="text-muted flex items-center gap-2">
              Fundo do PDF
              <Switch checked={showBg} onCheckedChange={setShowBg} aria-label="Mostrar o fundo" />
            </label>
            {showBg && (
              <div className="text-muted flex w-40 items-center gap-2">
                Opacidade
                <Slider
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={[opacity]}
                  onValueChange={([v]) => setOpacity(v ?? 1)}
                  thumbLabel="Opacidade do fundo"
                />
              </div>
            )}
            <div className="ml-auto flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Diminuir zoom"
                onClick={() => setScale((s) => Math.max(1.5, s - 0.4))}
              >
                <ZoomOut />
              </Button>
              <span className="text-muted w-10 text-center">{Math.round((scale / 3) * 100)}%</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Aumentar zoom"
                onClick={() => setScale((s) => Math.min(6, s + 0.4))}
              >
                <ZoomIn />
              </Button>
            </div>
          </div>
          <div className="bg-bg min-h-0 flex-1 overflow-auto" onClick={() => setSelected(null)}>
            <div className="flex min-w-max justify-center p-8">
              <SheetPaper
                size={layout.size}
                scale={scale}
                background={showBg ? (backgrounds?.[page] ?? null) : null}
                backgroundOpacity={opacity}
                aria-label={`Página ${page + 1}`}
              >
                {shown.map((f) => {
                  const status = statusOf(f.id)
                  const on = f.id === selected
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        select(f.id)
                      }}
                      title={`${f.label || f.key} · ${FIELD_LABEL[f.type]}`}
                      className={cn(
                        'absolute rounded-[3px] text-left',
                        on
                          ? 'border-accent bg-accent/20 z-10 border-2'
                          : status === 'review'
                            ? 'border-[1.5px] border-dashed border-[#d9822b] bg-[#d9822b]/15 hover:bg-[#d9822b]/25'
                            : 'border-[1.5px] border-[#3f8a4f] bg-[#3f8a4f]/10 hover:bg-[#3f8a4f]/20',
                      )}
                      style={{
                        left: f.x * scale,
                        top: f.y * scale,
                        width: f.w * scale,
                        height: f.h * scale,
                      }}
                    >
                      <span
                        className={cn(
                          'absolute -top-3.5 left-0 max-w-[160%] truncate rounded-sm px-1 text-[9px] leading-[13px] font-semibold whitespace-nowrap',
                          on
                            ? 'bg-accent text-accent-fg'
                            : status === 'review'
                              ? 'bg-[#d9822b] text-[#1a120a]'
                              : 'bg-[#3f8a4f] text-white',
                          !on && status !== 'review' && 'hidden',
                        )}
                      >
                        {f.label || f.key}
                        {status === 'review' && '?'}
                      </span>
                    </button>
                  )
                })}
              </SheetPaper>
            </div>
          </div>
        </div>

        <aside className="border-border bg-surface flex w-96 shrink-0 flex-col gap-4 overflow-y-auto border-l p-4">
          <section>
            <h2 className="text-muted mb-2 text-[11px] font-semibold tracking-widest uppercase">
              Revisão
            </h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Count label="Confirmados" value={counts.confirmed} className="text-success" />
              <Count label="Para revisar" value={counts.review} className="text-[#d9822b]" />
              <Count label="Ignorados" value={counts.ignored} className="text-muted" />
            </div>
          </section>

          {problem && (
            <p className="bg-danger/10 flex gap-2 rounded-lg p-2.5 text-xs">
              <AlertTriangle className="text-danger size-4 shrink-0" />
              {problem}
            </p>
          )}

          {field ? (
            <FieldCard
              key={field.id}
              field={field}
              meta={review[field.id] ?? blankReview}
              layout={layout}
              onChange={(patch) => update(field.id, patch)}
              onRetype={(type) => replace(retype(field, type))}
              onConfirm={() => confirm(field.id)}
              onIgnore={() => ignore(field.id)}
            />
          ) : (
            <div className="border-border text-muted rounded-xl border border-dashed p-4 text-sm">
              {toReview.length ? (
                <>
                  Clique num campo da folha para revisar, ou{' '}
                  <button
                    type="button"
                    className="text-accent font-semibold hover:underline"
                    onClick={() => select(toReview[0]!.id)}
                  >
                    comece pelo primeiro
                  </button>
                  .
                </>
              ) : (
                'Tudo revisado. Abra no editor para ajustar o que quiser, ou publique na mesa.'
              )}
            </div>
          )}

          {toReview.filter((f) => f.id !== selected).length > 0 && (
            <section className="flex flex-col gap-1">
              <h2 className="text-muted mb-1 text-[11px] font-semibold tracking-widest uppercase">
                Próximos para revisar
              </h2>
              {toReview
                .filter((f) => f.id !== selected)
                .slice(0, 6)
                .map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => select(f.id)}
                    className="hover:bg-surface-2 flex items-center gap-2 rounded-lg p-2 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        <span className="text-muted">{review[f.id]?.from ?? '?'}</span> →{' '}
                        {f.label || f.key}
                      </span>
                      <span className="text-muted block truncate text-xs">
                        {FIELD_LABEL[f.type]}
                        {review[f.id]?.note ? ` · ${review[f.id]!.note}` : ''}
                      </span>
                    </span>
                    <span className="text-muted text-xs tabular-nums">
                      {Math.round((review[f.id]?.confidence ?? 0) * 100)}%
                    </span>
                  </button>
                ))}
            </section>
          )}

          {pdf.formulas.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h2 className="text-muted mb-1 text-[11px] font-semibold tracking-widest uppercase">
                Fórmulas encontradas
              </h2>
              {pdf.formulas.map((m, i) => (
                <div key={i} className="bg-surface-2 rounded-lg p-2">
                  <code className="block text-xs break-words">{m.expr}</code>
                  <span
                    className={cn(
                      'text-[11px]',
                      m.source === 'pdf' ? 'text-success' : 'text-[#f7d2a8]',
                    )}
                  >
                    {m.source === 'pdf' ? 'Veio do próprio PDF' : 'Sugerida pela IA · confirme'}
                    {m.note ? ` · ${m.note}` : ''}
                  </span>
                </div>
              ))}
            </section>
          )}

          {ignored.length > 0 && (
            <section className="flex flex-col gap-1">
              <h2 className="text-muted mb-1 text-[11px] font-semibold tracking-widest uppercase">
                Ignorados
              </h2>
              {ignored.map((f) => (
                <div key={f.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm">
                  <EyeOff className="text-muted size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{f.label || f.key}</span>
                  <Button size="sm" variant="ghost" onClick={() => restore(f.id)}>
                    <RotateCcw /> Trazer de volta
                  </Button>
                </div>
              ))}
            </section>
          )}

          <label className="border-border mt-auto flex items-start gap-3 rounded-xl border p-3 text-sm">
            <Switch
              checked={background}
              onCheckedChange={setBackground}
              aria-label="Ficha fiel"
              className="mt-0.5"
            />
            <span>
              <span className="block font-semibold">
                {background ? 'Ficha fiel' : 'Ficha limpa'}
              </span>
              <span className="text-muted block text-xs">
                {background
                  ? 'Os jogadores preenchem por cima do fundo do PDF.'
                  : 'Os jogadores veem a folha com o visual do Tavernly, sem o fundo.'}{' '}
                O fundo fica visível só neste Portal.
              </span>
            </span>
          </label>
        </aside>
      </div>
    </div>
  )
}

const blankReview: FieldReview = { from: '', confidence: 1, note: '', status: 'confirmed' }

function Count({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <div className="bg-surface-2 rounded-lg p-2">
      <p className={cn('text-xl font-bold tabular-nums', className)}>{value}</p>
      <p className="text-muted text-[11px]">{label}</p>
    </div>
  )
}

/** The same field as another type, keeping its place, name and key. */
function retype(f: SheetField, type: FieldType): SheetField {
  const base = {
    id: f.id,
    key: f.key,
    label: f.label,
    page: f.page,
    x: f.x,
    y: f.y,
    w: f.w,
    h: f.h,
    editableBy: f.editableBy,
    ...(f.align ? { align: f.align } : {}),
    ...(f.size ? { size: f.size } : {}),
  }
  switch (type) {
    case 'checkboxes':
      return { ...base, type, count: 1 }
    case 'select':
      return { ...base, type, options: [{ label: 'Opção 1' }, { label: 'Opção 2' }] }
    case 'list':
      return { ...base, type, rows: Math.max(1, Math.min(40, Math.round(f.h / 6))) }
    case 'roll':
      return { ...base, type, roll: '1d20' }
    default:
      return { ...base, type } as SheetField
  }
}

/** The formula of a field that has one, by its property. */
const FORMULA_PROP: Partial<Record<FieldType, { prop: 'formula' | 'mod' | 'max'; label: string }>> =
  {
    number: { prop: 'formula', label: 'Fórmula (deixe vazio para o jogador escrever)' },
    attribute: { prop: 'mod', label: 'Modificador (fórmula)' },
    resource: { prop: 'max', label: 'Máximo (fórmula, ou vazio)' },
  }

function FieldCard({
  field: f,
  meta,
  layout,
  onChange,
  onRetype,
  onConfirm,
  onIgnore,
}: {
  field: SheetField
  meta: FieldReview
  layout: SheetLayout
  onChange: (patch: Partial<SheetField>) => void
  onRetype: (type: FieldType) => void
  onConfirm: () => void
  onIgnore: () => void
}) {
  const [key, setKey] = useState(f.key)
  const keyTaken = layout.fields.some((x) => x.id !== f.id && fieldKeys(x).includes(key))
  const keyError = !KEY_PATTERN.test(key)
    ? 'Letras minúsculas, números e _, começando por letra.'
    : keyTaken
      ? 'Outra campo já usa esta chave.'
      : null
  const formula = FORMULA_PROP[f.type]
  const record = f as Record<string, unknown>
  const formulaProblem = fieldFormulaProblem(f, sheetKeys(layout.fields))
  const rollable = f.type === 'number' || f.type === 'attribute' || f.type === 'roll'
  return (
    <section className="border-accent/50 bg-bg/40 flex flex-col gap-3 rounded-xl border p-3">
      <div>
        <p className="text-sm">
          <span className="text-muted">{meta.from || 'Campo'}</span> →{' '}
          <span className="font-semibold">{f.label || f.key}</span>
          {meta.status === 'review' && (
            <span className="ml-2 rounded-full bg-[#d9822b]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f7d2a8]">
              {Math.round(meta.confidence * 100)}%
            </span>
          )}
        </p>
        {meta.note && <p className="text-muted mt-1 text-xs">{meta.note}</p>}
      </div>
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted">Nome</span>
        <Input
          value={f.label}
          maxLength={60}
          onChange={(e) => onChange({ label: e.target.value })}
          className="h-9"
        />
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted">Chave (para fórmulas: @{key || '…'})</span>
        <Input
          value={key}
          maxLength={32}
          onChange={(e) => {
            const next = e.target.value.toLowerCase()
            setKey(next)
            if (
              KEY_PATTERN.test(next) &&
              !layout.fields.some((x) => x.id !== f.id && fieldKeys(x).includes(next))
            )
              onChange({ key: next })
          }}
          className="h-9 font-mono"
        />
        {keyError && <span className="text-danger">{keyError}</span>}
      </label>
      <label className="flex flex-col gap-1 text-xs">
        <span className="text-muted">Tipo</span>
        <Select
          value={f.type}
          onValueChange={(v) => onRetype(v as FieldType)}
          options={FIELD_TYPES.filter((t) => t !== 'title').map((t) => ({
            value: t,
            label: FIELD_LABEL[t],
          }))}
          className="h-9"
        />
      </label>
      {formula && (
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">{formula.label}</span>
          <Input
            value={(record[formula.prop] as string | undefined) ?? ''}
            maxLength={200}
            onChange={(e) =>
              onChange({ [formula.prop]: e.target.value.trim() ? e.target.value : undefined })
            }
            className="h-9 font-mono"
            placeholder={formula.prop === 'mod' ? `mod(@${f.key})` : '10 + @destreza'}
          />
        </label>
      )}
      {rollable && (
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-muted">Rolagem ao clicar</span>
          <Input
            value={(record.roll as string | undefined) ?? ''}
            maxLength={200}
            onChange={(e) =>
              onChange({
                roll: e.target.value.trim() || f.type === 'roll' ? e.target.value : undefined,
              })
            }
            className="h-9 font-mono"
            placeholder={`1d20+{@${f.key}}`}
          />
        </label>
      )}
      {formulaProblem && <p className="text-danger text-xs">{formulaProblem}</p>}
      <div className="flex gap-2">
        <Button size="sm" variant="primary" className="flex-1" onClick={onConfirm}>
          <Check /> {meta.status === 'review' ? 'Confirmar e próximo' : 'Próximo'}
        </Button>
        <Button size="sm" variant="ghost" onClick={onIgnore}>
          <EyeOff /> Ignorar
        </Button>
      </div>
    </section>
  )
}
