import type { SheetTemplate } from '@share/shared/sheet'
import { useEffect, useState } from 'react'
import { sheetApi } from '@/lib/sheet-api'

/**
 * The page images behind an imported sheet. The server hands short-lived
 * URLs; each image is downloaded once and kept as an object URL for as long
 * as the app runs (a template's pages never change).
 */

const cache = new Map<string, Promise<string[] | null>>()

function load(templateId: string): Promise<string[] | null> {
  let pending = cache.get(templateId)
  if (!pending) {
    pending = sheetApi
      .backgrounds(templateId)
      .then(({ urls }) =>
        Promise.all(
          urls.map(async (url) => {
            const res = await fetch(url)
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            return URL.createObjectURL(await res.blob())
          }),
        ),
      )
      .catch((error: unknown) => {
        console.warn('[sheet backgrounds] not loaded', error)
        cache.delete(templateId)
        return null
      })
    cache.set(templateId, pending)
  }
  return pending
}

/** The pages of this template's PDF, by page; null while loading or when it has none. */
export function useSheetBackgrounds(
  template: Pick<SheetTemplate, 'id' | 'origin' | 'pdf'> | null | undefined,
): string[] | null {
  const id = template?.origin === 'pdf' && template.pdf ? template.id : null
  const [pages, setPages] = useState<{ id: string; urls: string[] } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    void load(id).then((urls) => {
      if (live && urls) setPages({ id, urls })
    })
    return () => {
      live = false
    }
  }, [id])
  return id && pages?.id === id ? pages.urls : null
}

/** Whether the fields of this template sit over its PDF (ficha fiel). */
export const isFaithful = (template: Pick<SheetTemplate, 'pdf'> | null | undefined) =>
  !!template?.pdf?.background
