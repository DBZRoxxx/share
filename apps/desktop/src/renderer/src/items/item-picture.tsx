import { Package } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase()

/** An item's picture, or its initials. Its size comes from `className` or `style`. */
export function ItemPicture({
  url,
  name,
  className,
  style,
}: {
  url: string | null | undefined
  name: string
  className?: string
  style?: React.CSSProperties
}) {
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'bg-wood text-parchment flex shrink-0 items-center justify-center overflow-hidden rounded-lg leading-none font-semibold',
        className,
      )}
    >
      {url && broken !== url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          loading="lazy"
          className="size-full object-cover"
          onError={() => setBroken(url)}
        />
      ) : (
        <span style={{ fontSize: '0.8em' }}>
          {initials(name) || <Package style={{ width: '1.2em', height: '1.2em' }} />}
        </span>
      )}
    </span>
  )
}
