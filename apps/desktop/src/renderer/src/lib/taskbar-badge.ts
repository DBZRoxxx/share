import { useEffect } from 'react'
import { useChat } from '@/room/chat-store'
import { useFriends } from '@/stores/friends'
import { usePortals } from '@/stores/portals'
import { badgeText, unseenCount } from '@/stores/unseen-logic'

/** Drawn at 32 px: Windows shows the overlay at 16 px, so this stays sharp on hi-DPI screens. */
const SIZE = 32
/** `--color-danger`, as on the mention badges inside the app. */
const RED = '#d9534a'

const images = new Map<string, string>()

/** The red dot with the count, as a PNG data URL for the taskbar overlay. */
function badgeImage(text: string): string {
  const hit = images.get(text)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.fillStyle = RED
  ctx.beginPath()
  ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2)
  ctx.fill()
  // Smaller type as the number gets longer, so it stays inside the dot.
  const fontSize = text.length === 1 ? 22 : text.length === 2 ? 17 : 12
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 ${fontSize}px "Segoe UI Variable Text", "Segoe UI", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, SIZE / 2, SIZE / 2 + 1)
  const url = canvas.toDataURL('image/png')
  images.set(text, url)
  return url
}

const currentCount = () =>
  unseenCount(
    usePortals.getState().portals,
    useFriends.getState().threads,
    useChat.getState().mentions,
  )

/**
 * Keeps the taskbar icon's red count current: mentions of the user (`@here`
 * included) in any chat, plus Sussurro messages not read yet. Signing out
 * empties the stores, so the badge goes away with it.
 */
export function useTaskbarBadge() {
  useEffect(() => {
    // Apps installed before the badge have no setBadge in their preload.
    const setBadge = window.share.app.setBadge as
      ((count: number, image: string | null) => Promise<void>) | undefined
    if (!setBadge) return

    let shown = -1
    const update = () => {
      const count = currentCount()
      if (count === shown) return
      shown = count
      setBadge(count, count > 0 ? badgeImage(badgeText(count)) : null).catch((error: unknown) => {
        console.warn('[badge] set failed', error)
        // The next change sends it again, even if it is the same number.
        if (shown === count) shown = -1
      })
    }
    update()
    const stops = [
      usePortals.subscribe(update),
      useFriends.subscribe(update),
      useChat.subscribe(update),
    ]
    return () => {
      for (const stop of stops) stop()
      void setBadge(0, null)
    }
  }, [])
}
