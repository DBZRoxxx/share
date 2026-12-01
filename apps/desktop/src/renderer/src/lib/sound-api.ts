import type {
  PortalSound,
  SoundCreate,
  SoundsResponse,
  SoundUpdate,
  SoundUrlsResponse,
} from '@share/shared/soundboard'
import { upload } from '@vercel/blob/client'
import { useAuth } from '@/stores/auth'
import { AccountError } from './account-api'
import { WEB_URL } from './config'
import { apiCall, send } from './portal-api'

/** The Portal's painel de sons (apps/web/app/api/portals/[pid]/sounds). */
export const soundApi = {
  list: (portalId: string) => apiCall<SoundsResponse>(`/api/portals/${portalId}/sounds`),
  register: (portalId: string, body: SoundCreate) =>
    apiCall<PortalSound>(`/api/portals/${portalId}/sounds`, send('POST', body)),
  update: (portalId: string, soundId: string, body: SoundUpdate) =>
    apiCall<PortalSound>(`/api/portals/${portalId}/sounds/${soundId}`, send('PATCH', body)),
  remove: (portalId: string, soundId: string) =>
    apiCall<void>(`/api/portals/${portalId}/sounds/${soundId}`, send('DELETE')),
  urls: (portalId: string, ids: string[]) =>
    apiCall<SoundUrlsResponse>(`/api/portals/${portalId}/sounds/urls?ids=${ids.join(',')}`),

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
    try {
      const result = await upload(pathname, file, {
        access: 'private',
        handleUploadUrl: `${WEB_URL}/api/portals/${portalId}/sounds/upload`,
        headers: { Authorization: `Bearer ${token}` },
        contentType,
        onUploadProgress: ({ percentage }) => onProgress?.(percentage),
        abortSignal: signal,
      })
      return result.pathname
    } catch (error) {
      // fetch's own "Failed to fetch": the server (or the store) didn't answer.
      if (error instanceof TypeError) {
        throw new AccountError('Não foi possível enviar o som: o servidor não respondeu.', 0)
      }
      throw error
    }
  },
}
