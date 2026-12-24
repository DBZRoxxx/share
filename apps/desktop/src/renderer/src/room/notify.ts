import { toast } from 'sonner'
import { avatarImage, avatarPhotoImage } from '@/lib/avatar-image'
import { playSound, type SoundKind } from '@/lib/sounds'
import { useAuth } from '@/stores/auth'
import { useAvatars } from '@/stores/avatars'
import { useCall } from '@/stores/call'
import { goToCall, useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'
import { useChat } from './chat-store'
import { quietStatus, type ChatNotice } from './notify-rules'
import { useRoomUi } from './room-ui'

/** Test hook: the e2e driver reads what was shown. */
declare global {
  interface Window {
    __notified?: { title: string; body: string; native: boolean }[]
  }
}

/**
 * The window is hidden in the tray, minimized or behind other apps. With
 * background throttling off (to keep streams smooth) `document.hidden` never
 * turns true, so focus is what tells.
 */
export function inBackground(): boolean {
  return document.hidden || !document.hasFocus()
}

/**
 * The user is Ocupado or Offline: no notification sounds, Windows
 * notifications or toasts (calls still ring, people joining or leaving the call
 * are still heard; the taskbar count still adds up).
 */
export function quiet(): boolean {
  return quietStatus(useAuth.getState().profile?.status)
}

/** The voice channel's chat is on screen (its view is open with the chat tab). */
function voiceChatVisible(): boolean {
  const target = useCall.getState().target
  const { view } = useNav.getState()
  if (!target || useRoomUi.getState().panel !== 'chat') return false
  return target.kind === 'dm'
    ? view.name === 'friends' && view.userId === target.peerId
    : view.name === 'portal' && view.channelId === target.channelId
}

function openChatAt(messageId: string) {
  void window.share.app.show()
  const target = useCall.getState().target
  if (target) goToCall(target)
  useRoomUi.getState().setPanel('chat')
  // Let the panel mount before scrolling to the message.
  setTimeout(() => useChat.getState().setHighlight(messageId), 150)
}

/** Who a notification is from: its icon is their avatar. */
export interface NotifyPerson {
  id: string
  name: string
  /** Their photo, when the caller knows it (otherwise looked up). */
  avatarUrl?: string | null
}

/** The person's photo URL, from the caller or what the app already knows. */
function photoUrlOf(p: NotifyPerson): string | null {
  if (p.avatarUrl) return p.avatarUrl
  const known = useAvatars.getState().urls[p.id]
  if (known) return known
  for (const members of Object.values(usePortals.getState().members)) {
    const url = members.find((m) => m.userId === p.id)?.avatarUrl
    if (url) return url
  }
  return null
}

/**
 * The person's avatar as a PNG data URL: their photo, or their initial on
 * their color (as in the app) when they have none or it doesn't load.
 */
async function personIcon(p: NotifyPerson): Promise<string> {
  const url = photoUrlOf(p)
  const photo = url ? await avatarPhotoImage(url) : null
  return photo ?? avatarImage(p.id, p.name)
}

/** What to run when each Windows notification is clicked, by id. */
const clickHandlers = new Map<string, () => void>()
const MAX_HANDLERS = 50
let listening = false

/**
 * A Windows notification, shown by the main process (which logs when Windows
 * refuses one). Silent: the app plays its own sound and respects its volume.
 * Its icon is the avatar of `from`; the app icon when it comes from no one.
 */
export function notifyNative(
  title: string,
  body: string,
  onClick: () => void,
  from?: NotifyPerson,
) {
  window.__notified?.push({ title, body, native: true })
  if (!listening) {
    listening = true
    window.share.notifications.onClick((id) => {
      const handler = clickHandlers.get(id)
      clickHandlers.delete(id)
      handler?.()
    })
  }
  const id = crypto.randomUUID()
  clickHandlers.set(id, onClick)
  while (clickHandlers.size > MAX_HANDLERS) {
    clickHandlers.delete(clickHandlers.keys().next().value as string)
  }
  void (from ? personIcon(from) : Promise.resolve(undefined))
    .then((icon) =>
      window.share.notifications.show({
        id,
        title,
        body,
        icon: icon?.startsWith('data:') ? icon : undefined,
      }),
    )
    .then((result) => {
      // The unread marks still show; the main process logged why.
      if (!result.ok) console.warn('[notify] Windows notification failed:', result.error)
    })
    .catch((error: unknown) => console.warn('[notify] Windows notification failed:', error))
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

export interface Attention {
  title: string
  body: string
  /** Sound to play first (null: none). */
  sound: SoundKind | null
  /** In-app toast id: a newer one with the same id replaces it. */
  toastId: string
  /** Toast text, when it should differ from `body`. */
  description?: string
  actionLabel?: string
  onClick: () => void
  /** Who it is from: the Windows notification shows their avatar. */
  from?: NotifyPerson
}

/**
 * Sound, then a Windows notification when the app is in the background (and
 * the user keeps them on), or an in-app toast when it is in front.
 */
export function notifyAttention(n: Attention) {
  if (quiet()) return
  if (n.sound) playSound(n.sound)
  if (inBackground()) {
    if (usePrefs.getState().notifications.desktop) notifyNative(n.title, n.body, n.onClick, n.from)
    return
  }
  window.__notified?.push({ title: n.title, body: n.body, native: false })
  toast(n.title, {
    id: n.toastId,
    description: n.description ?? (n.body ? clip(n.body, 120) : undefined),
    action: { label: n.actionLabel ?? 'Abrir', onClick: n.onClick },
  })
}

/** Sound + Windows notification or toast, depending on where the user is looking. */
export function deliverChatNotice(notice: ChatNotice) {
  if (quiet()) return
  playSound(notice.kind)
  const { desktop } = usePrefs.getState().notifications
  if (inBackground()) {
    if (desktop) {
      notifyNative(notice.title, notice.body, () => openChatAt(notice.messageId), {
        id: notice.from,
        name: notice.fromName,
      })
    }
    return
  }
  // Reading the chat already: the sound is enough.
  if (voiceChatVisible()) return
  window.__notified?.push({ title: notice.title, body: notice.body, native: false })
  toast(notice.title, {
    id: 'chat-message',
    description: clip(notice.body, 120),
    action: { label: 'Abrir chat', onClick: () => openChatAt(notice.messageId) },
  })
}

/**
 * Someone joined or left the room: a sound whatever the user's status (they are
 * in the call), plus a Windows notification when the app is in the background.
 * Returns false when the user turned these off or is Ocupado/Offline (no
 * Windows notification, and the caller skips its toast too).
 */
export function notifyPresence(
  person: { identity: string; name: string; avatarUrl?: string | null },
  joined: boolean,
): boolean {
  const { name, avatarUrl } = person
  const { joinLeave, desktop } = usePrefs.getState().notifications
  if (!joinLeave) return false
  playSound(joined ? 'join' : 'leave')
  if (quiet()) return false
  if (inBackground() && desktop) {
    notifyNative(
      joined ? `${name} entrou na sala` : `${name} saiu da sala`,
      joined ? 'Clique para abrir o Tavernly.' : '',
      () => void window.share.app.show(),
      { id: person.identity, name, avatarUrl },
    )
  }
  return true
}
