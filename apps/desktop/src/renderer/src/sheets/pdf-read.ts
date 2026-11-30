import {
  PDF_LABELS_MAX,
  PDF_MAX_BYTES,
  PDF_PAGE_IMAGE_MAX_BYTES,
  PDF_WIDGETS_MAX,
  type PdfLabel,
  type PdfWidget,
  type PdfWidgetKind,
} from '@share/shared/sheet-import'
import { SHEET_PAGES_MAX } from '@share/shared/sheet'
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

/**
 * Reads a character sheet PDF on this computer (Fase 7): the size of each
 * page, its form fields, the printed words and each page as a JPEG. Nothing
 * of the PDF itself leaves the computer; the server gets these.
 *
 * Coordinates are PDF points with the origin at the top left, y going down.
 */

GlobalWorkerOptions.workerSrc = workerUrl

/** The longest side of a page image: sharp enough to read, small enough to send. */
const IMAGE_LONG_SIDE = 1600

export class PdfReadError extends Error {}

export interface OpenedPdf {
  doc: PDFDocumentProxy
  name: string
  bytes: number
  pageCount: number
}

export async function openPdf(file: File): Promise<OpenedPdf> {
  if (file.size > PDF_MAX_BYTES) throw new PdfReadError('O PDF passa de 32 MB.')
  const data = new Uint8Array(await file.arrayBuffer())
  try {
    const doc = await getDocument({ data }).promise
    return { doc, name: file.name, bytes: file.size, pageCount: doc.numPages }
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new PdfReadError('Este PDF tem senha. Tire a senha e tente de novo.')
    }
    throw new PdfReadError('Não deu para abrir este PDF.')
  }
}

export interface ReadPage {
  width: number
  height: number
  image: Blob
  /** For the preview while it imports. */
  url: string
}

export interface ReadPdf {
  pages: ReadPage[]
  widgets: PdfWidget[]
  labels: PdfLabel[]
}

/** Field kinds from pdf.js annotation data. */
function widgetKind(a: Record<string, unknown>): PdfWidgetKind | null {
  switch (a.fieldType) {
    case 'Tx':
      return a.multiLine ? 'multiline' : 'text'
    case 'Btn':
      if (a.pushButton) return null
      return a.radioButton ? 'radio' : 'checkbox'
    case 'Ch':
      return 'choice'
    default:
      return null
  }
}

/**
 * Reads the chosen pages (indexes in the PDF, up to four), calling `onPage`
 * as each one is done.
 */
export async function readPdf(
  pdf: OpenedPdf,
  pageIndexes: number[],
  onPage?: (done: number) => void,
): Promise<ReadPdf> {
  const pages: ReadPage[] = []
  const widgets: PdfWidget[] = []
  const labels: PdfLabel[] = []
  for (const [i, index] of pageIndexes.slice(0, SHEET_PAGES_MAX).entries()) {
    const page = await pdf.doc.getPage(index + 1)
    const viewport = page.getViewport({ scale: 1 })
    const rect = (r: number[]) => {
      const [x1, y1] = viewport.convertToViewportPoint(r[0]!, r[1]!) as number[]
      const [x2, y2] = viewport.convertToViewportPoint(r[2]!, r[3]!) as number[]
      const x = Math.min(x1!, x2!)
      const y = Math.min(y1!, y2!)
      return {
        x: Math.max(0, x),
        y: Math.max(0, y),
        w: Math.abs(x2! - x1!) + Math.min(0, x),
        h: Math.abs(y2! - y1!) + Math.min(0, y),
      }
    }

    for (const a of (await page.getAnnotations({ intent: 'display' })) as Record<
      string,
      unknown
    >[]) {
      if (a.subtype !== 'Widget' || a.hidden || widgets.length >= PDF_WIDGETS_MAX) continue
      const kind = widgetKind(a)
      if (!kind || !Array.isArray(a.rect)) continue
      const box = rect(a.rect as number[])
      if (box.w < 2 || box.h < 2) continue
      const options = Array.isArray(a.options)
        ? (a.options as { displayValue?: unknown; exportValue?: unknown }[])
            .map((o) => String(o.displayValue ?? o.exportValue ?? '').slice(0, 60))
            .filter(Boolean)
            .slice(0, 40)
        : undefined
      widgets.push({
        id: `w${widgets.length}`,
        page: i,
        ...box,
        kind,
        name: String(a.fieldName ?? a.alternativeText ?? '').slice(0, 120),
        ...(options?.length ? { options } : {}),
      })
    }

    const text = await page.getTextContent()
    for (const item of text.items) {
      if (!('str' in item) || !item.str.trim() || labels.length >= PDF_LABELS_MAX) continue
      const [px, py] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]) as [
        number,
        number,
      ]
      const h = Math.abs(item.height) || Math.hypot(item.transform[2], item.transform[3])
      labels.push({
        page: i,
        x: px,
        y: py - h,
        w: Math.abs(item.width),
        h,
        text: item.str.trim().slice(0, 120),
      })
    }

    const scale = IMAGE_LONG_SIDE / Math.max(viewport.width, viewport.height)
    const shown = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(shown.width)
    canvas.height = Math.round(shown.height)
    // Form fields are drawn too: their printed borders are part of the sheet.
    await page.render({ canvas, viewport: shown, background: '#ffffff' }).promise
    const image = await jpeg(canvas)
    page.cleanup()
    pages.push({
      width: viewport.width,
      height: viewport.height,
      image,
      url: URL.createObjectURL(image),
    })
    onPage?.(i + 1)
  }
  return { pages, widgets, labels }
}

/** The canvas as a JPEG under the upload limit (lower quality if it has to). */
async function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    )
    if (blob && blob.size <= PDF_PAGE_IMAGE_MAX_BYTES) return blob
  }
  throw new PdfReadError('Uma página ficou grande demais para enviar.')
}

/** Whether the first pages have form fields (a fillable PDF). */
export async function hasFormFields(pdf: OpenedPdf): Promise<boolean> {
  for (let i = 1; i <= Math.min(pdf.pageCount, SHEET_PAGES_MAX); i++) {
    const annotations = (await (await pdf.doc.getPage(i)).getAnnotations()) as {
      subtype?: string
    }[]
    if (annotations.some((a) => a.subtype === 'Widget')) return true
  }
  return false
}

/** A small image of a page, for choosing pages. */
export async function thumbnail(pdf: OpenedPdf, index: number, width = 160): Promise<string> {
  const page = await pdf.doc.getPage(index + 1)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport, background: '#ffffff' }).promise
  page.cleanup()
  return canvas.toDataURL('image/jpeg', 0.7)
}
