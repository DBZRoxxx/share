import { useState } from 'react'
import { cn } from '@/lib/utils'

const SIZES = {
  sm: 'size-8 text-[11px]',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-20 text-2xl',
} as const

const LINKING = new Set([
  'a',
  'o',
  'as',
  'os',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'e',
  'em',
  'no',
  'na',
  'the',
  'of',
])

/** Two letters for a Portal without an image: first letters of two words, or the first two. */
export function portalInitials(name: string): string {
  // "Portal de Teste" is PT, not PD: skip the little linking words.
  const all = name.trim().split(/\s+/).filter(Boolean)
  const words = all.length > 2 ? all.filter((w) => !LINKING.has(w.toLowerCase())) : all
  const letters =
    words.length > 1
      ? `${Array.from(words[0]!)[0]}${Array.from(words[1]!)[0]}`
      : name.trim().slice(0, 2)
  return letters.toUpperCase() || '?'
}

/** A Portal's icon: its image, or its initials on its color. */
export function PortalIcon({
  name,
  iconUrl,
  hue,
  size = 'md',
  className,
}: {
  name: string
  iconUrl: string | null
  hue: number
  size?: keyof typeof SIZES
  className?: string
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const showImage = iconUrl && broken !== iconUrl
  return (
    <span
      className={cn(
        'font-display flex shrink-0 items-center justify-center overflow-hidden rounded-full font-bold text-white select-none',
        SIZES[size],
        className,
      )}
      style={{ background: `hsl(${hue} 40% 32%)` }}
      aria-hidden="true"
    >
      {showImage ? (
        <img
          src={iconUrl}
          alt=""
          className="size-full object-cover"
          draggable={false}
          onError={() => setBroken(iconUrl)}
        />
      ) : (
        portalInitials(name)
      )}
    </span>
  )
}

/** Colors offered for a Portal icon (hues). */
export const PORTAL_HUES = [30, 0, 340, 280, 230, 190, 140, 90] as const
