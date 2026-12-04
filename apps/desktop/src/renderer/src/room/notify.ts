import { toast } from 'sonner'
import { avatarImage, avatarPhotoImage } from '@/lib/avatar-image'
import { playSound, type SoundKind } from '@/lib/sounds'
import { useCall } from '@/stores/call'
import { goToCall, useNav } from '@/stores/nav'
import { usePrefs } from '@/stores/prefs'
import { useChat } from './chat-store'
import type { ChatNotice } from './notify-rules'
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

/** What to run when each Windows notification is clicked, by id. */
const clickHandlers = new Map<string, () => void>()
const MAX_HANDLERS = 50
let listening = false

/**
 * A Windows notification, shown by the main process (which logs when Windows
 * refuses one). Silent: the app plays its own sound and respects its volume.
 * `icon` is a PNG data URL; the app icon otherwise.
 */
export function notifyNative(title: string, body: string, onClick: () => void, icon?: string) {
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
  void window.share.notifications
    .show({ id, title, body, icon: icon?.startsWith('data:') ? icon : undefined })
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
  icon?: string
}

/**
 * Sound, then a Windows notification when the app is in the background (and
 * the user keeps them on), or an in-app toast when it is in front.
 */
export function notifyAttention(n: Attention) {
  if (n.sound) playSound(n.sound)
  if (inBackground()) {
    if (usePrefs.getState().notifications.desktop) notifyNative(n.title, n.body, n.onClick, n.icon)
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
  playSound(notice.kind)
  const { desktop } = usePrefs.getState().notifications
  if (inBackground()) {
    if (desktop) {
      notifyNative(notice.title, notice.body, () => openChatAt(notice.messageId))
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
 * Someone joined or left the room: sound for everyone, plus a Windows
 * notification when the app is in the background. Returns false when the
 * user turned these off (the caller skips its toast too).
 */
export function notifyPresence(
  person: { identity: string; name: string; avatarUrl?: string | null },
  joined: boolean,
): boolean {
  const { name, avatarUrl } = person
  const { joinLeave, desktop } = usePrefs.getState().notifications
  if (!joinLeave) return false
  playSound(joined ? 'join' : 'leave')
  if (inBackground() && desktop) {
    void (async () => {
      // Their photo, or their initial on their color, as in the room.
      const photo = avatarUrl ? await avatarPhotoImage(avatarUrl) : null
      notifyNative(
        joined ? `${name} entrou na sala` : `${name} saiu da sala`,
        joined ? 'Clique para abrir o Share.' : '',
        () => void window.share.app.show(),
        photo ?? avatarImage(person.identity, name),
      )
    })()
  }
  return true
}
