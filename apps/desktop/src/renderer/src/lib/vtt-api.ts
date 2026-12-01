import type {
  SceneCreate,
  SceneUpdate,
  VttAsset,
  VttAssetCreate,
  VttAssetKind,
  VttAssetsResponse,
  VttFogResponse,
  VttItemsResponse,
  VttOp,
  VttOpsResponse,
  VttScene,
  VttScenesResponse,
  VttUrlsResponse,
} from '@share/shared/vtt'
import { upload } from '@vercel/blob/client'
import { useAuth } from '@/stores/auth'
import { AccountError } from './account-api'
import { WEB_URL } from './config'
import { apiCall, send } from './portal-api'

/** The VTT: the Portal's maps and tokens, a mesa's scenes and their items (apps/web/app/api). */
export const vttApi = {
  assets: (portalId: string, kind?: VttAssetKind) =>
    apiCall<VttAssetsResponse>(`/api/portals/${portalId}/vtt/assets${kind ? `?kind=${kind}` : ''}`),
  registerAsset: (portalId: string, body: VttAssetCreate) =>
    apiCall<VttAsset>(`/api/portals/${portalId}/vtt/assets`, send('POST', body)),
  deleteAsset: (portalId: string, assetId: string) =>
    apiCall<void>(`/api/portals/${portalId}/vtt/assets/${assetId}`, send('DELETE')),
  urls: (portalId: string, ids: string[]) =>
    apiCall<VttUrlsResponse>(`/api/portals/${portalId}/vtt/urls?ids=${ids.join(',')}`),

  /** Uploads a file straight to the private store; resolves with its pathname. */
  async uploadFile(
    portalId: string,
    pathname: string,
    file: Blob,
    contentType: string,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const token = useAuth.getState().token
    if (!WEB_URL) throw new AccountError('Este build do app não tem servidor configurado.', 0)
    if (!token) throw new AccountError('Entre de novo.', 401, 'unauthorized')
    const result = await upload(pathname, file, {
      access: 'private',
      handleUploadUrl: `${WEB_URL}/api/portals/${portalId}/vtt/assets/upload`,
      headers: { Authorization: `Bearer ${token}` },
      contentType,
      multipart: file.size > 8 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => onProgress?.(percentage),
      abortSignal: signal,
    })
    return result.pathname
  },

  scenes: (channelId: string) => apiCall<VttScenesResponse>(`/api/tables/${channelId}/vtt/scenes`),
  createScene: (channelId: string, body: Partial<SceneCreate> & { name: string }) =>
    apiCall<VttScene>(`/api/tables/${channelId}/vtt/scenes`, send('POST', body)),
  updateScene: (channelId: string, sceneId: string, body: SceneUpdate) =>
    apiCall<VttScene>(`/api/tables/${channelId}/vtt/scenes/${sceneId}`, send('PATCH', body)),
  deleteScene: (channelId: string, sceneId: string) =>
    apiCall<void>(`/api/tables/${channelId}/vtt/scenes/${sceneId}`, send('DELETE')),

  fog: (channelId: string, sceneId: string) =>
    apiCall<VttFogResponse>(`/api/tables/${channelId}/vtt/scenes/${sceneId}/fog`),
  saveFog: (channelId: string, sceneId: string, image: string) =>
    apiCall<void>(`/api/tables/${channelId}/vtt/scenes/${sceneId}/fog`, send('PUT', { image })),
  resetFog: (channelId: string, sceneId: string) =>
    apiCall<void>(`/api/tables/${channelId}/vtt/scenes/${sceneId}/fog`, send('DELETE')),

  items: (channelId: string, sceneId: string, after: number) =>
    apiCall<VttItemsResponse>(
      `/api/tables/${channelId}/vtt/scenes/${sceneId}/items?after=${after}`,
    ),
  ops: (channelId: string, sceneId: string, ops: VttOp[]) =>
    apiCall<VttOpsResponse>(
      `/api/tables/${channelId}/vtt/scenes/${sceneId}/items`,
      send('POST', { ops }),
    ),
}
