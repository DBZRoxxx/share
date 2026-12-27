import type {
  ChatEvent,
  ChatEventsResponse,
  ChatFileUrlResponse,
  ChatPostResponse,
} from '@share/shared/chat'
import type { ErrorResponse } from '@share/shared'
import type { LiveBackgroundResponse, LiveLayout, LiveLayoutSave } from '@share/shared/live-layout'
import type {
  BansResponse,
  ChannelCreate,
  ChannelUpdate,
  InviteAcceptResponse,
  InviteCreate,
  InvitePreview,
  InvitesResponse,
  MembersResponse,
  PortalChannel,
  PortalCreate,
  PortalInvite,
  PortalResponse,
  PortalsResponse,
  PortalUpdate,
  StreamPreviewResponse,
  VoiceResponse,
  VoiceTokenResponse,
} from '@share/shared/portal'
import type {
  ClassCreate,
  ClassUpdate,
  MemberClassesEdit,
  OverrideUpdate,
  OverridesResponse,
  PortalClass,
} from '@share/shared/permissions'
import { upload } from '@vercel/blob/client'
import { useAuth } from '@/stores/auth'
import { AccountError } from './account-api'
import { ChatApiError } from './chat-api'
import { WEB_URL } from './config'
import { withServerTime } from './server-clock'

/**
 * Calls to the Portal endpoints (apps/web/app/api/{portals,channels,invites}),
 * signed with the account session. A 401 ends the session.
 */

export async function apiCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!WEB_URL) throw new AccountError('Este build do app não tem servidor configurado.', 0)
  const token = useAuth.getState().token
  if (!token) throw new AccountError('Entre de novo.', 401, 'unauthorized')
  let res: Response
  try {
    res = await fetch(`${WEB_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
      signal: init.signal ?? AbortSignal.timeout(20_000),
    })
  } catch {
    throw new AccountError('Não foi possível falar com o servidor. Verifique sua internet.', 0)
  }
  if (res.status === 401) {
    useAuth.getState().expire()
    throw new AccountError('Sua sessão expirou. Entre de novo.', 401, 'unauthorized')
  }
  if (res.status === 204) return undefined as T
  const body = (await res.json().catch(() => null)) as (T & ErrorResponse) | null
  if (!res.ok) {
    throw new AccountError(
      body?.error ?? `Erro no servidor (${res.status}).`,
      res.status,
      body?.code,
    )
  }
  return body as T
}

export const send = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})

export const portalApi = {
  list: () => apiCall<PortalsResponse>('/api/portals'),
  get: (id: string) => apiCall<PortalResponse>(`/api/portals/${id}`),
  create: (input: PortalCreate) => apiCall<PortalResponse>('/api/portals', send('POST', input)),
  update: (id: string, input: PortalUpdate) =>
    apiCall<PortalResponse>(`/api/portals/${id}`, send('PATCH', input)),
  remove: (id: string) => apiCall<void>(`/api/portals/${id}`, send('DELETE')),
  leave: (id: string) => apiCall<void>(`/api/portals/${id}/leave`, send('POST')),
  uploadIcon: (id: string, image: Blob) =>
    apiCall<PortalResponse>(`/api/portals/${id}/icon`, {
      method: 'POST',
      body: image,
      headers: { 'Content-Type': image.type || 'image/webp' },
    }),

  members: (id: string) => apiCall<MembersResponse>(`/api/portals/${id}/members`),
  editMemberClasses: (id: string, userId: string, edit: MemberClassesEdit) =>
    apiCall<void>(`/api/portals/${id}/members/${userId}/classes`, send('PATCH', edit)),
  removeMember: (id: string, userId: string) =>
    apiCall<void>(`/api/portals/${id}/members/${userId}`, send('DELETE')),
  approve: (id: string, userId: string) =>
    apiCall<void>(`/api/portals/${id}/members/${userId}/approve`, send('POST')),
  bans: (id: string) => apiCall<BansResponse>(`/api/portals/${id}/bans`),
  ban: (id: string, userId: string) =>
    apiCall<void>(`/api/portals/${id}/bans/${userId}`, send('PUT')),
  unban: (id: string, userId: string) =>
    apiCall<void>(`/api/portals/${id}/bans/${userId}`, send('DELETE')),

  createChannel: (id: string, input: ChannelCreate) =>
    apiCall<PortalChannel>(`/api/portals/${id}/channels`, send('POST', input)),
  updateChannel: (channelId: string, input: ChannelUpdate) =>
    apiCall<PortalChannel>(`/api/channels/${channelId}`, send('PATCH', input)),
  removeChannel: (channelId: string) => apiCall<void>(`/api/channels/${channelId}`, send('DELETE')),
  orderChannels: (id: string, ids: string[]) =>
    apiCall<void>(`/api/portals/${id}/channels/order`, send('PUT', { ids })),

  createClass: (id: string, input: ClassCreate) =>
    apiCall<PortalClass>(`/api/portals/${id}/classes`, send('POST', input)),
  updateClass: (id: string, classId: string, input: ClassUpdate) =>
    apiCall<PortalClass>(`/api/portals/${id}/classes/${classId}`, send('PATCH', input)),
  removeClass: (id: string, classId: string) =>
    apiCall<void>(`/api/portals/${id}/classes/${classId}`, send('DELETE')),
  orderClasses: (id: string, ids: string[]) =>
    apiCall<void>(`/api/portals/${id}/classes/order`, send('PUT', { ids })),
  overrides: (channelId: string) =>
    apiCall<OverridesResponse>(`/api/channels/${channelId}/overrides`),
  setOverride: (channelId: string, classId: string, input: OverrideUpdate) =>
    apiCall<void>(`/api/channels/${channelId}/overrides/${classId}`, send('PUT', input)),
  setMemberOverride: (channelId: string, userId: string, input: OverrideUpdate) =>
    apiCall<void>(`/api/channels/${channelId}/overrides/members/${userId}`, send('PUT', input)),

  invites: (id: string) => apiCall<InvitesResponse>(`/api/portals/${id}/invites`),
  createInvite: (id: string, input: InviteCreate) =>
    apiCall<PortalInvite>(`/api/portals/${id}/invites`, send('POST', input)),
  revokeInvite: (id: string, code: string) =>
    apiCall<void>(`/api/portals/${id}/invites/${code}`, send('DELETE')),
  previewInvite: (code: string) => apiCall<InvitePreview>(`/api/invites/${code}`),
  acceptInvite: (code: string) =>
    apiCall<InviteAcceptResponse>(`/api/invites/${code}/accept`, send('POST')),

  voice: (id: string) => apiCall<VoiceResponse>(`/api/portals/${id}/voice`),
  voiceToken: (channelId: string, refresh = false) =>
    apiCall<VoiceTokenResponse>(
      `/api/channels/${channelId}/token${refresh ? '?refresh=1' : ''}`,
      send('POST'),
    ),
  leftVoice: (channelId: string) => apiCall<void>(`/api/channels/${channelId}/left`, send('POST')),
  /** Takes someone out of a voice channel. */
  disconnectVoice: (channelId: string, userId: string) =>
    apiCall<void>(`/api/channels/${channelId}/voice/${userId}`, send('DELETE')),
  /** Moves someone in a voice channel to another one (their app switches calls). */
  moveVoice: (channelId: string, userId: string, toChannelId: string) =>
    apiCall<void>(`/api/channels/${channelId}/voice/${userId}/move`, send('POST', { toChannelId })),
  /** The user's microphone, camera or screen changed: the Portal's lists show it. */
  voiceState: (channelId: string) =>
    apiCall<void>(`/api/channels/${channelId}/voice-state`, send('POST')),
  /** The user's own Modo Live in a voice channel. */
  liveLayout: (channelId: string) => apiCall<LiveLayout>(`/api/channels/${channelId}/layout`),
  saveLiveLayout: (channelId: string, layout: LiveLayoutSave) =>
    apiCall<void>(`/api/channels/${channelId}/layout`, send('PUT', layout)),
  /** The wallpaper behind the user's Modo Live in a voice channel (an image, sent as is). */
  uploadLiveBackground: (channelId: string, image: Blob) =>
    apiCall<LiveBackgroundResponse>(`/api/channels/${channelId}/layout/background`, {
      method: 'POST',
      body: image,
      headers: { 'Content-Type': image.type || 'image/webp' },
    }),
  removeLiveBackground: (channelId: string) =>
    apiCall<void>(`/api/channels/${channelId}/layout/background`, send('DELETE')),
  /** A frame of the user's screen share, for the preview on their profile card. */
  uploadStreamPreview: (channelId: string, image: Blob) =>
    apiCall<void>(`/api/channels/${channelId}/stream-preview`, {
      method: 'PUT',
      body: image,
      headers: { 'Content-Type': image.type || 'image/webp' },
    }),
  removeStreamPreview: (channelId: string) =>
    apiCall<void>(`/api/channels/${channelId}/stream-preview`, send('DELETE')),
  /** The last frame of someone's screen share in a channel the user sees. */
  streamPreview: (channelId: string, userId: string) =>
    apiCall<StreamPreviewResponse>(`/api/channels/${channelId}/stream-preview/${userId}`),
}

/** Wraps account errors as chat errors, which the chat sync knows how to retry. */
async function chatCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await apiCall<T>(path, init)
  } catch (error) {
    if (error instanceof AccountError) throw new ChatApiError(error.message, error.status)
    throw error
  }
}

/** Text channel messages and files (same event format as the room chat). */
export const channelApi = {
  events: (channelId: string, after: number) =>
    withServerTime(() =>
      chatCall<ChatEventsResponse>(`/api/channels/${channelId}/events?after=${after}`),
    ),
  post: (channelId: string, events: ChatEvent[]) =>
    withServerTime(() =>
      chatCall<ChatPostResponse>(`/api/channels/${channelId}/events`, send('POST', { events })),
    ),
  read: (channelId: string, seq: number) =>
    chatCall<void>(`/api/channels/${channelId}/read`, send('POST', { seq })),
  /** The user is typing there (the others are told; nothing is stored). */
  typing: (channelId: string) => chatCall<void>(`/api/channels/${channelId}/typing`, send('POST')),
  fileUrl: async (channelId: string, fileId: string) =>
    (
      await chatCall<ChatFileUrlResponse>(
        `/api/channels/${channelId}/files/${fileId}`,
        send('POST'),
      )
    ).url,

  /** Uploads straight to the private Blob store; the API only signs the upload. */
  async upload(
    channelId: string,
    fileId: string,
    file: File,
    onProgress: (percent: number) => void,
    signal?: AbortSignal,
  ): Promise<{ pathname: string }> {
    const token = useAuth.getState().token
    if (!WEB_URL || !token) throw new ChatApiError('Entre de novo.', 401)
    const name = file.name.replace(/[^\w.\- ()[\]]+/g, '_').slice(-120) || 'arquivo'
    const blob = await upload(`channels/${channelId}/${fileId}/${name}`, file, {
      access: 'private',
      handleUploadUrl: `${WEB_URL}/api/channels/${channelId}/upload`,
      headers: { Authorization: `Bearer ${token}` },
      contentType: file.type || 'application/octet-stream',
      multipart: file.size > 8 * 1024 * 1024,
      onUploadProgress: ({ percentage }) => onProgress(percentage),
      abortSignal: signal,
    })
    return { pathname: blob.pathname }
  },
}
