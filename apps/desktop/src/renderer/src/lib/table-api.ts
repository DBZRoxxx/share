import type {
  NotesResponse,
  RollMode,
  RollResponse,
  TableCreate,
  TableDetail,
  TableMeUpdate,
  TableNote,
  TableTag,
  TableUpdate,
} from '@share/shared/table'
import { apiCall, send } from './portal-api'

/** Mesas (apps/web/app/api/tables and /api/portals/<id>/tables). */
export const tableApi = {
  create: (portalId: string, input: TableCreate) =>
    apiCall<TableDetail>(`/api/portals/${portalId}/tables`, send('POST', input)),
  get: (id: string) => apiCall<TableDetail>(`/api/tables/${id}`),
  update: (id: string, input: TableUpdate) =>
    apiCall<TableDetail>(`/api/tables/${id}`, send('PATCH', input)),
  remove: (id: string) => apiCall<void>(`/api/tables/${id}`, send('DELETE')),
  join: (id: string) => apiCall<TableDetail>(`/api/tables/${id}/join`, send('POST')),
  setMember: (id: string, userId: string, change: { tag?: TableTag; admin?: boolean }) =>
    apiCall<TableDetail>(`/api/tables/${id}/members/${userId}`, send('PATCH', change)),
  /** What the user chooses for themselves: the color of their dice, who they speak as. */
  me: (id: string, change: TableMeUpdate) =>
    apiCall<TableDetail>(`/api/tables/${id}/me`, send('PATCH', change)),
  /** The Jogadores top to bottom in the column of cameras (every one of them). */
  orderSeats: (id: string, order: string[]) =>
    apiCall<TableDetail>(`/api/tables/${id}/seats`, send('PUT', { order })),
  removeMember: (id: string, userId: string) =>
    apiCall<void>(`/api/tables/${id}/members/${userId}`, send('DELETE')),
  roll: (id: string, input: { expr: string; label?: string; mode?: RollMode }) =>
    apiCall<RollResponse>(`/api/tables/${id}/roll`, send('POST', input)),
  notes: (id: string) => apiCall<NotesResponse>(`/api/tables/${id}/notes`),
  note: (id: string, to: string[], text: string) =>
    apiCall<TableNote>(`/api/tables/${id}/notes`, send('POST', { to, text })),
  schedule: (id: string, at: string, note: string) =>
    apiCall<TableDetail>(`/api/tables/${id}/schedule`, send('PUT', { at, note })),
  unschedule: (id: string) => apiCall<TableDetail>(`/api/tables/${id}/schedule`, send('DELETE')),
  rsvp: (id: string, answer: 'yes' | 'no') =>
    apiCall<TableDetail>(`/api/tables/${id}/rsvp`, send('POST', { answer })),
}
