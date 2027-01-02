import type {
  GiveItem,
  ItemImageResponse,
  TableItem,
  TableItemInput,
  TableItemsResponse,
} from '@share/shared/items'
import type { CharacterResponse } from '@share/shared/sheet'
import { apiCall, send } from './portal-api'

/** The Mestre's items at a mesa (apps/web/app/api/tables/[cid]/items) and giving them out. */
export const itemApi = {
  list: (channelId: string) => apiCall<TableItemsResponse>(`/api/tables/${channelId}/items`),
  create: (channelId: string, item: TableItemInput) =>
    apiCall<TableItem>(`/api/tables/${channelId}/items`, send('POST', item)),
  update: (channelId: string, id: string, item: TableItemInput) =>
    apiCall<TableItem>(`/api/tables/${channelId}/items/${id}`, send('PATCH', item)),
  remove: (channelId: string, id: string) =>
    apiCall<void>(`/api/tables/${channelId}/items/${id}`, send('DELETE')),
  uploadImage: (channelId: string, image: Blob) =>
    apiCall<ItemImageResponse>(`/api/tables/${channelId}/items/image`, {
      method: 'POST',
      body: image,
      headers: { 'Content-Type': image.type || 'image/webp' },
    }),
  give: (characterId: string, gift: GiveItem) =>
    apiCall<CharacterResponse>(`/api/characters/${characterId}/items`, send('POST', gift)),
}
