/**
 * Where profile photos may come from: our public avatars Blob store, or the
 * photo the user already has on Discord/Google. The desktop CSP allows the same hosts.
 */
export function isAllowedAvatarUrl(value: string): boolean {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  const host = url.hostname
  return (
    host.endsWith('.public.blob.vercel-storage.com') ||
    host === 'cdn.discordapp.com' ||
    host.endsWith('.googleusercontent.com')
  )
}

export const AVATAR_MAX_BYTES = 1024 * 1024
export const AVATAR_TYPES = ['image/webp', 'image/png', 'image/jpeg'] as const
