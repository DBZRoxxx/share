import { SHEET_PAGES_MAX } from '@share/shared/sheet'
import { importedSize, type ImportMode } from '@share/shared/sheet-import'
import { ArrowLeft, Check, FileText, Loader2, TriangleAlert, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { useNav } from '@/stores/nav'
import { useSheets } from '@/stores/sheets'
import {
  hasFormFields,
  openPdf,
  PdfReadError,
  readPdf,
  thumbnail,
  type OpenedPdf,
  type ReadPdf,
} from './pdf-read'

/**
 * Importar ficha de PDF (B14). The PDF is read here, on the computer; its
 * pages go to the private store and Claude reads them on the server. The new
 * sheet arrives as a draft of the mesa, then the review (B15) opens.
 */

type Step = 'read' | 'upload' | 'ai' | 'build'
const STEPS: Step[] = ['read', 'upload', 'ai', 'build']

interface Progress {
  step: Step
  pagesRead: number
  fields: number
}

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`

export function SheetImportScreen({ channelId }: { channelId: string }) {
  const [pdf, setPdf] = useState<(OpenedPdf & { hasForm: boolean }) | null>(null)
  const [thumbs, setThumbs] = useState<string[]>([])
  const [chosen, setChosen] = useState<number[]>([])
  const [mode, setMode] = useState<ImportMode>('faithful')
  const [declared, setDeclared] = useState(false)
  const [opening, setOpening] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [read, setRead] = useState<ReadPdf | null>(null)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => () => void pdf?.doc.loadingTask.destroy(), [pdf])

  const choose = async (file: File) => {
    setError(null)
    setOpening(true)
    try {
      const opened = await openPdf(file)
      setPdf({ ...opened, hasForm: await hasFormFields(opened).catch(() => false) })
      setChosen(Array.from({ length: Math.min(SHEET_PAGES_MAX, opened.pageCount) }, (_, i) => i))
      setThumbs([])
      const shown = Math.min(opened.pageCount, 12)
      const next: string[] = []
      for (let i = 0; i < shown; i++) {
        next.push(await thumbnail(opened, i, 120))
        setThumbs([...next])
      }
    } catch (e) {
      setPdf(null)
      setError(e instanceof PdfReadError ? e.message : 'Não deu para abrir este PDF.')
    } finally {
      setOpening(false)
    }
  }

  const togglePage = (i: number) =>
    setChosen((c) =>
      c.includes(i)
        ? c.filter((p) => p !== i)
        : c.length >= SHEET_PAGES_MAX
          ? c
          : [...c, i].sort((a, b) => a - b),
    )

  const run = async () => {
    if (!pdf || !chosen.length || !declared) return
    const controller = new AbortController()
    abort.current = controller
    setError(null)
    setProgress({ step: 'read', pagesRead: 0, fields: 0 })
    try {
      const result = await readPdf(pdf, chosen, (done) =>
        setProgress((p) => p && { ...p, pagesRead: done }),
      )
      setRead(result)
      setProgress((p) => p && { ...p, step: 'upload' })
      const importId = crypto.randomUUID()
      const images: string[] = []
      for (const [i, page] of result.pages.entries()) {
        images.push(
          await sheetApi.uploadImportPage(channelId, importId, i, page.image, controller.signal),
        )
      }
      setProgress((p) => p && { ...p, step: 'ai' })
      const templateId = await sheetApi.importSheet(
        channelId,
        {
          importId,
          fileName: pdf.name.slice(0, 120),
          mode,
          declared: true,
          pages: result.pages.map((p, i) => ({
            width: p.width,
            height: p.height,
            image: images[i]!,
          })),
          widgets: result.widgets,
          labels: result.labels,
        },
        (event) => {
          if (event.step === 'ai')
            setProgress((p) => p && { ...p, step: 'ai', fields: event.fields })
          if (event.step === 'build') setProgress((p) => p && { ...p, step: 'build' })
        },
        controller.signal,
      )
      void useSheets.getState().loadTableSheets(channelId)
      useNav.getState().openSheetReview(templateId, channelId)
    } catch (e) {
      if (controller.signal.aborted) return
      setProgress(null)
      setError(e instanceof Error ? e.message : 'A importação falhou.')
    }
  }

  const running = !!progress
  const size = pdf && read ? importedSize(read.pages) : null

  return (
    <div className="flex h-full flex-col">
      <TitleBar>
        <button
          type="button"
          onClick={() => {
            if (running && !window.confirm('Cancelar a importação?')) return
            useNav.getState().back()
          }}
          className="no-drag text-muted hover:bg-surface-2 hover:text-fg flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold"
        >
          <ArrowLeft className="size-4" /> Voltar à mesa
        </button>
        <span className="font-display truncate text-sm font-bold">Importar ficha de PDF</span>
        <span className="text-muted hidden truncate text-xs md:inline">
          vira um modelo de ficha editável
        </span>
      </TitleBar>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="border-border flex w-[520px] shrink-0 flex-col gap-6 overflow-y-auto border-r p-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
              Arquivo
            </h2>
            {pdf ? (
              <div className="border-border bg-surface flex items-center gap-3 rounded-xl border p-3">
                <span className="bg-danger/15 text-danger flex size-11 shrink-0 items-center justify-center rounded-lg text-xs font-bold">
                  PDF
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{pdf.name}</p>
                  <p className="text-muted text-xs">
                    {pdf.pageCount} {pdf.pageCount === 1 ? 'página' : 'páginas'} ·{' '}
                    {formatSize(pdf.bytes)} ·{' '}
                    {pdf.hasForm ? 'formulário preenchível' : 'sem formulário'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={running}
                  onClick={() => input.current?.click()}
                >
                  Trocar arquivo
                </Button>
              </div>
            ) : (
              <button
                type="button"
                disabled={opening}
                onClick={() => input.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  const file = e.dataTransfer.files[0]
                  if (file) void choose(file)
                }}
                className="border-border hover:border-accent hover:bg-surface flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center"
              >
                {opening ? (
                  <Loader2 className="text-accent size-6 animate-spin" />
                ) : (
                  <Upload className="text-accent size-6" />
                )}
                <span className="font-semibold">Escolha o PDF da ficha</span>
                <span className="text-muted text-xs">ou arraste para cá</span>
              </button>
            )}
            <p className="text-muted text-xs">
              Aceita PDF com formulário, PDF comum e ficha escaneada, até 32 MB. Sem formulário, a
              IA encontra os campos pela imagem e as posições saem aproximadas.
            </p>
            <input
              ref={input}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void choose(file)
                e.target.value = ''
              }}
            />
          </section>

          {pdf && pdf.pageCount > 1 && (
            <section className="flex flex-col gap-2">
              <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
                Páginas
              </h2>
              <p className="text-muted text-xs">
                {pdf.pageCount > SHEET_PAGES_MAX
                  ? `Uma ficha tem até ${SHEET_PAGES_MAX} páginas. Escolha quais importar.`
                  : 'Desmarque as páginas que não são da ficha (capa, instruções).'}
              </p>
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: Math.min(pdf.pageCount, 12) }, (_, i) => {
                  const on = chosen.includes(i)
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={running}
                      onClick={() => togglePage(i)}
                      aria-pressed={on}
                      className={cn(
                        'relative w-20 overflow-hidden rounded-md border-2 bg-white transition',
                        on ? 'border-accent' : 'border-border opacity-50 hover:opacity-80',
                      )}
                    >
                      {thumbs[i] ? (
                        <img src={thumbs[i]} alt={`Página ${i + 1}`} className="w-full" />
                      ) : (
                        <div className="aspect-[3/4]" />
                      )}
                      <span className="bg-bg/80 text-fg absolute right-1 bottom-1 rounded px-1 text-[10px] font-semibold">
                        {i + 1}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <h2 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
              Como montar a ficha
            </h2>
            {(
              [
                [
                  'faithful',
                  'Ficha fiel',
                  'Os campos ficam por cima do fundo do PDF, nas mesmas posições.',
                ],
                [
                  'clean',
                  'Ficha limpa',
                  'Mesmas posições, sem o fundo. A folha usa o visual do Tavernly.',
                ],
              ] as const
            ).map(([id, title, desc]) => (
              <button
                key={id}
                type="button"
                disabled={running}
                onClick={() => setMode(id)}
                aria-pressed={mode === id}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-3 text-left',
                  mode === id ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border-2',
                    mode === id ? 'border-accent' : 'border-muted',
                  )}
                >
                  {mode === id && <span className="bg-accent size-2 rounded-full" />}
                </span>
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="text-muted block text-xs">{desc}</span>
                </span>
              </button>
            ))}
            {size && (
              <p className="text-muted text-xs">
                Folha de {size.w} × {size.h} mm, igual ao PDF.
              </p>
            )}
          </section>

          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={declared}
              disabled={running}
              onChange={(e) => setDeclared(e.target.checked)}
              className="accent-accent mt-0.5 size-4 shrink-0"
            />
            <span>
              Declaro que posso usar este arquivo. O fundo da ficha fica visível só dentro deste
              Portal.
              <span className="text-muted mt-1 block text-xs">
                Para achar os campos, as páginas escolhidas são enviadas ao Google Gemini, que pode
                usá-las para melhorar os produtos do Google. O PDF inteiro não sai do seu
                computador.
              </span>
            </span>
          </label>

          {error && (
            <p className="bg-danger/10 flex gap-2 rounded-lg p-3 text-sm">
              <TriangleAlert className="text-danger size-4 shrink-0" />
              {error}
            </p>
          )}

          <Button
            variant="primary"
            disabled={!pdf || !chosen.length || !declared || running}
            onClick={() => void run()}
          >
            {running ? <Loader2 className="animate-spin" /> : <FileText />}
            {running ? 'Convertendo…' : 'Converter em ficha'}
          </Button>
        </div>

        <div className="bg-bg flex min-w-0 flex-1 flex-col items-center gap-6 overflow-y-auto p-8">
          {progress ? (
            <>
              <Steps progress={progress} pdf={pdf} read={read} pages={chosen.length} />
              {read?.pages[0] && (
                <PagePreview
                  url={read.pages[0].url}
                  page={read.pages[0]}
                  boxes={read.widgets.filter((w) => w.page === 0)}
                  done={progress.step === 'build' ? Infinity : progress.fields}
                />
              )}
            </>
          ) : pdf && thumbs[chosen[0] ?? 0] ? (
            <div className="flex flex-col items-center gap-3">
              <img
                src={thumbs[chosen[0] ?? 0]}
                alt="Primeira página"
                className="w-72 rounded-sm bg-white shadow-xl shadow-black/40"
              />
              <p className="text-muted text-xs">
                {pdf.hasForm
                  ? 'Os campos do formulário viram campos da ficha, nas mesmas posições.'
                  : 'Sem formulário: a IA vai procurar os espaços para escrever.'}
              </p>
            </div>
          ) : (
            <p className="text-muted m-auto max-w-sm text-center text-sm">
              Escolha a ficha oficial do seu sistema. A IA dá nome, tipo e fórmula a cada campo, e
              você revisa os que ficarem em dúvida antes de publicar.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

function Steps({
  progress,
  pdf,
  read,
  pages,
}: {
  progress: Progress
  pdf: (OpenedPdf & { hasForm: boolean }) | null
  read: ReadPdf | null
  pages: number
}) {
  const at = STEPS.indexOf(progress.step)
  const widgets = read?.widgets.length ?? 0
  const info: Record<Step, [string, string]> = {
    read: [
      'Lendo o PDF',
      at > 0
        ? `${pages} ${pages === 1 ? 'página' : 'páginas'}, ${pdf?.hasForm ? 'formulário encontrado' : 'sem formulário'}`
        : `Página ${Math.min(progress.pagesRead + 1, pages)} de ${pages}`,
    ],
    upload: [
      'Extraindo campos',
      widgets
        ? `${widgets} campos com posição e tamanho; enviando as páginas`
        : 'A IA vai achar os campos pela imagem; enviando as páginas',
    ],
    ai: [
      'Interpretando com IA',
      progress.fields
        ? `${progress.fields}${widgets ? ` de uns ${widgets}` : ''} campos com nome e tipo. Costuma levar menos de um minuto.`
        : 'Dando nome, tipo e fórmula a cada campo. Costuma levar menos de um minuto.',
    ],
    build: ['Montando na folha', 'Cada campo na mesma posição do PDF'],
  }
  return (
    <ol className="flex w-full max-w-md flex-col gap-2">
      {STEPS.map((step, i) => {
        const done = i < at
        const now = i === at
        return (
          <li
            key={step}
            className={cn(
              'flex items-center gap-3 rounded-xl border p-3',
              now ? 'border-accent bg-surface' : 'border-border',
              !done && !now && 'opacity-60',
            )}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                done
                  ? 'bg-success/20 text-success'
                  : now
                    ? 'bg-accent text-accent-fg'
                    : 'bg-surface-2',
              )}
            >
              {done ? (
                <Check className="size-4" />
              ) : now ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                i + 1
              )}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{info[step][0]}</span>
              <span className="text-muted block text-xs">{info[step][1]}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** The first page with its form fields, turning green as Claude names them. */
function PagePreview({
  url,
  page,
  boxes,
  done,
}: {
  url: string
  page: { width: number; height: number }
  boxes: { id: string; x: number; y: number; w: number; h: number }[]
  done: number
}) {
  return (
    <div className="relative w-80 shrink-0 overflow-hidden rounded-sm bg-white shadow-xl shadow-black/40">
      <img src={url} alt="Página 1" className="w-full" />
      {boxes.map((b, i) => (
        <span
          key={b.id}
          className={cn(
            'absolute rounded-[2px] transition-colors duration-500',
            i < done
              ? 'border border-[#3f8a4f] bg-[#3f8a4f]/15'
              : 'border border-dashed border-[#a8987c]',
          )}
          style={{
            left: `${(b.x / page.width) * 100}%`,
            top: `${(b.y / page.height) * 100}%`,
            width: `${(b.w / page.width) * 100}%`,
            height: `${(b.h / page.height) * 100}%`,
          }}
        />
      ))}
    </div>
  )
}
