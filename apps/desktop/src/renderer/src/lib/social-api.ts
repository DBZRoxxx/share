import type {
  Activity,
  DmsResponse,
  DmThread,
  FriendsResponse,
  RingEndReason,
  UserCard,
  UserSummary,
} from '@share/shared/social'
import { useAuth } from '@/stores/auth'
import { WEB_URL } from './config'
import { apiCall, send } from './portal-api'

/** Amigos, Sussurros, profile cards, presence and rings (apps/web/app/api/{friends,dms,users,presence}). */
export const socialApi = {
  friends: () => apiCall<FriendsResponse>('/api/friends'),
  ask: (nickname: string) =>
    apiCall<{ user: UserSummary; state: 'friends' | 'outgoing' }>(
      '/api/friends',
      send('POST', { nickname }),
    ),
  accept: (userId: string) => apiCall<void>(`/api/friends/${userId}/accept`, send('POST')),
  /** Declines, cancels or removes. */
  drop: (userId: string) => apiCall<void>(`/api/friends/${userId}`, send('DELETE')),
  block: (userId: string) => apiCall<void>(`/api/blocks/${userId}`, send('POST')),
  unblock: (userId: string) => apiCall<void>(`/api/blocks/${userId}`, send('DELETE')),

  dms: () => apiCall<DmsResponse>('/api/dms'),
  openDm: (userId: string) => apiCall<DmThread>('/api/dms', send('POST', { userId })),
  /** Accepts a message request, or refuses (hides) it. */
  respondDm: (channelId: string, state: 'accepted' | 'ignored') =>
    apiCall<void>(`/api/dms/${channelId}`, send('PATCH', { state })),
  card: (userId: string) => apiCall<UserCard>(`/api/users/${userId}`),

  heartbeat: (activity: Activity) => apiCall<void>('/api/presence', send('POST', { activity })),
  /** The app is closing: best effort, survives the window going away. */
  offline() {
    const token = useAuth.getState().token
    if (!WEB_URL || !token) return
    void fetch(`${WEB_URL}/api/presence/offline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => undefined)
  },

  ring: (channelId: string) => apiCall<void>(`/api/channels/${channelId}/ring`, send('POST')),
  ringEnd: (channelId: string, reason: RingEndReason) =>
    apiCall<void>(`/api/channels/${channelId}/ring-end`, send('POST', { reason })),
}
