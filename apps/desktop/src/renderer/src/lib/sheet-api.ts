import type {
  CharacterResponse,
  CharactersResponse,
  SheetLayout,
  SheetTemplate,
  TableSheetsResponse,
} from '@share/shared/sheet'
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
  saveTemplate: (templateId: string, layout: SheetLayout, name?: string) =>
    apiCall<SheetTemplate>(`/api/sheets/${templateId}`, send('PUT', { layout, name })),

  tableCharacters: (channelId: string) =>
    apiCall<CharactersResponse>(`/api/tables/${channelId}/characters`),
  myCharacters: () => apiCall<CharactersResponse>('/api/me/characters'),
  createCharacter: (channelId: string, templateId: string, name: string) =>
    apiCall<CharacterResponse>(
      `/api/tables/${channelId}/characters`,
      send('POST', { templateId, name }),
    ),
  character: (id: string) => apiCall<CharacterResponse>(`/api/characters/${id}`),
  patchCharacter: (id: string, patch: { name?: string; data?: Record<string, unknown> }) =>
    apiCall<CharacterResponse>(`/api/characters/${id}`, send('PATCH', patch)),
  deleteCharacter: (id: string) => apiCall<void>(`/api/characters/${id}`, send('DELETE')),
  uploadImage: (id: string, field: string, image: Blob) =>
    apiCall<CharacterResponse>(
      `/api/characters/${id}/portrait?field=${encodeURIComponent(field)}`,
      { method: 'POST', body: image, headers: { 'Content-Type': image.type || 'image/webp' } },
    ),
  submit: (id: string) => apiCall<CharacterResponse>(`/api/characters/${id}/submit`, send('POST')),
  review: (id: string, action: 'approve' | 'return', note: string) =>
    apiCall<CharacterResponse>(`/api/characters/${id}/review`, send('POST', { action, note })),
}
