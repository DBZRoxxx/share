import type { LinkPreview, LinkPreviewResponse } from '@share/shared/link-preview'
import { useEffect, useState } from 'react'
import { useAuth } from '@/stores/auth'
import { WEB_URL } from './config'

/**
 * Link previews under chat messages (apps/web/app/api/unfurl). Each link is
 * asked for once per session, however many messages or chats show it; a
 * failure just means no card.
 */

const previews = new Map<string, Promise<LinkPreview | null>>()

export function fetchPreview(url: string): Promise<LinkPreview | null> {
  let pending = previews.get(url)
  if (!pending) {
    pending = load(url)
    previews.set(url, pending)
    // Network errors may be passing: let a later render try again.
    pending.catch(() => previews.delete(url))
  }
  return pending.catch(() => null)
}

async function load(url: string): Promise<LinkPreview | null> {
  const token = useAuth.getState().token
  if (!WEB_URL || !token) return null
  const res = await fetch(`${WEB_URL}/api/unfurl?${new URLSearchParams({ url })}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (res.status === 429 || res.status >= 500) throw new Error(`unfurl ${res.status}`)
  if (!res.ok) return null
  return (await res.json()) as LinkPreviewResponse
}

/*
 * Proxied images, as blob: URLs: the page's CSP allows blob: images but not
 * the web app's host, and fetch() is allowed to reach it. The browser's HTTP
 * cache still applies to the fetch.
 */
const IMAGES_MAX = 100
const images = new Map<string, Promise<string | null>>()

function fetchPreviewImage(id: string): Promise<string | null> {
  const hit = images.get(id)
  if (hit) {
    // Most recently used goes last.
    images.delete(id)
    images.set(id, hit)
    return hit
  }
  const pending = fetch(`${WEB_URL}/api/unfurl/image/${id}`, {
    signal: AbortSignal.timeout(20_000),
  })
    .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
    .catch(() => null)
  images.set(id, pending)
  while (images.size > IMAGES_MAX) {
    const [oldest, url] = images.entries().next().value!
    images.delete(oldest)
    void url.then((u) => u && URL.revokeObjectURL(u))
  }
  return pending
}

/** The preview for `url`, fetched once `enabled` (the message is on screen). */
export function useLinkPreview(url: string, enabled: boolean): LinkPreview | null {
  const [preview, setPreview] = useState<{ url: string; value: LinkPreview | null } | null>(null)
  useEffect(() => {
    if (!enabled) return
    let live = true
    void fetchPreview(url).then((value) => live && setPreview({ url, value }))
    return () => {
      live = false
    }
  }, [url, enabled])
  return preview?.url === url ? preview.value : null
}

/** The image to show for a preview: direct (YouTube) or through the proxy. */
export function usePreviewImage(preview: LinkPreview | null): string | null {
  const id = preview?.imageId
  const [image, setImage] = useState<{ id: string; src: string | null } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    void fetchPreviewImage(id).then((src) => live && setImage({ id, src }))
    return () => {
      live = false
    }
  }, [id])
  if (preview?.thumb) return preview.thumb
  return id && image?.id === id ? image.src : null
}
