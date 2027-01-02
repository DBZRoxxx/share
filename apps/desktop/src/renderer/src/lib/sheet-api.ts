import type {
  CharacterResponse,
  CharactersResponse,
  SheetLayout,
  SheetTemplate,
  TableSheetsResponse,
} from '@share/shared/sheet'
import type {
  SheetBackgroundsResponse,
  SheetImportEvent,
  SheetImportRequest,
  SheetReviewSave,
} from '@share/shared/sheet-import'
import type { ErrorResponse } from '@share/shared'
import type { TableDetail } from '@share/shared/table'
import { upload } from '@vercel/blob/client'
import { useAuth } from '@/stores/auth'
import { AccountError } from './account-api'
import { WEB_URL } from './config'
import { apiCall, send } from './portal-api'

/** Fichas: templates, the sheets of a mesa and characters (apps/web/app/api). */
export const sheetApi = {
  tableSheets: (channelId: string) =>
    apiCall<TableSheetsResponse>(`/api/tables/${channelId}/sheets`),
  addSheet: (channelId: string, system: string) =>
    apiCall<TableSheetsResponse>(`/api/tables/${channelId}/sheets`, send('POST', { system })),
  setSheetState: (channelId: string, templateId: string, state: 'published' | 'unpublished') =>
    apiCall<TableSheetsResponse>(
      `/api/tables/${channelId}/sheets/${templateId}`,
      send('POST', { state }),
    ),
  template: (templateId: string) => apiCall<SheetTemplate>(`/api/sheets/${templateId}`),
  saveTemplate: (
    templateId: string,
    layout: SheetLayout,
    name?: string,
    review?: SheetReviewSave,
  ) => apiCall<SheetTemplate>(`/api/sheets/${templateId}`, send('PUT', { layout, name, review })),
  /** Short-lived URLs of an imported sheet's pages (404 when it has none). */
  backgrounds: (templateId: string) =>
    apiCall<SheetBackgroundsResponse>(`/api/sheets/${templateId}/backgrounds`),
  uploadImportPage,
  importSheet,

  tableCharacters: (channelId: string) =>
    apiCall<CharactersResponse>(`/api/tables/${channelId}/characters`),
  /** `ownerId`: the Jogador it is for, when the Mestre makes it for one. */
  createCharacter: (channelId: string, templateId: string, name: string, ownerId?: string) =>
    apiCall<CharacterResponse>(
      `/api/tables/${channelId}/characters`,
      send('POST', { templateId, name, ownerId }),
    ),
  character: (id: string) => apiCall<CharacterResponse>(`/api/characters/${id}`),
  /** `removedRows`: the lines taken out of the inventories in `data`. */
  patchCharacter: (
    id: string,
    patch: { name?: string; data?: Record<string, unknown>; removedRows?: string[] },
  ) => apiCall<CharacterResponse>(`/api/characters/${id}`, send('PATCH', patch)),
  deleteCharacter: (id: string) => apiCall<void>(`/api/characters/${id}`, send('DELETE')),
  duplicateCharacter: (id: string) =>
    apiCall<CharacterResponse>(`/api/characters/${id}/duplicate`, send('POST')),
  /** The Mestre hands it to a Jogador (or takes it for themselves). */
  setOwner: (id: string, userId: string) =>
    apiCall<CharacterResponse>(`/api/characters/${id}/owner`, send('POST', { userId })),
  /** Puts it on its owner's portrait. */
  putInPlay: (id: string) => apiCall<TableDetail>(`/api/characters/${id}/play`, send('POST')),
  uploadImage: (id: string, field: string, image: Blob) =>
    apiCall<CharacterResponse>(
      `/api/characters/${id}/portrait?field=${encodeURIComponent(field)}`,
      { method: 'POST', body: image, headers: { 'Content-Type': image.type || 'image/webp' } },
    ),
  submit: (id: string) => apiCall<CharacterResponse>(`/api/characters/${id}/submit`, send('POST')),
  review: (id: string, action: 'approve' | 'return', note: string) =>
    apiCall<CharacterResponse>(`/api/characters/${id}/review`, send('POST', { action, note })),
}

function token(): string {
  const value = useAuth.getState().token
  if (!WEB_URL) throw new AccountError('Este build do app não tem servidor configurado.', 0)
  if (!value) throw new AccountError('Entre de novo.', 401, 'unauthorized')
  return value
}

/** One page image of a PDF being imported, straight to the private store. */
async function uploadImportPage(
  channelId: string,
  importId: string,
  page: number,
  image: Blob,
  signal?: AbortSignal,
): Promise<string> {
  const result = await upload(`sheet-imports/${importId}/p${page}.jpg`, image, {
    access: 'private',
    handleUploadUrl: `${WEB_URL}/api/tables/${channelId}/sheets/import/upload`,
    headers: { Authorization: `Bearer ${token()}` },
    contentType: 'image/jpeg',
    abortSignal: signal,
  })
  return result.pathname
}

/**
 * Runs the import on the server, calling `onEvent` for each line of its
 * progress. Resolves with the new template's id.
 */
async function importSheet(
  channelId: string,
  body: SheetImportRequest,
  onEvent: (event: SheetImportEvent) => void,
  signal?: AbortSignal,
): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${WEB_URL}/api/tables/${channelId}/sheets/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AccountError('Não foi possível falar com o servidor. Verifique sua internet.', 0)
  }
  if (!res.ok || !res.body) {
    const error = (await res.json().catch(() => null)) as ErrorResponse | null
    throw new AccountError(error?.error ?? `Erro ${res.status}`, res.status, error?.code)
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (value) buffer += value
    let newline: number
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line) continue
      const event = JSON.parse(line) as SheetImportEvent
      if (event.step === 'error') throw new AccountError(event.error, 500)
      if (event.step === 'done') return event.templateId
      onEvent(event)
    }
    if (done) break
  }
  throw new AccountError('A importação parou no meio. Tente de novo.', 0)
}
