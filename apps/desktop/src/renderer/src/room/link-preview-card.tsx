import { Play } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useLinkPreview, usePreviewImage } from '@/lib/link-preview'
import { cn } from '@/lib/utils'

/** True once the element has come near the screen (and stays true). */
function useSeen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true)
      },
      { rootMargin: '300px 0px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, seen])
  return seen
}

function ExternalLink({
  href,
  className,
  children,
  label,
}: {
  href: string
  className?: string
  children: ReactNode
  label?: string
}) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className} aria-label={label}>
      {children}
    </a>
  )
}

/**
 * The Open Graph card under a message with a link: site, title, description
 * and picture. Nothing shows until the preview is ready, or when the page has
 * none, so messages don't jump around.
 */
export function LinkPreviewCard({ url }: { url: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const seen = useSeen(ref)
  const preview = useLinkPreview(url, seen)
  const image = usePreviewImage(preview)
  const [failed, setFailed] = useState<string | null>(null)

  if (!preview) return <div ref={ref} />

  const broken = !!image && failed === image
  const hasImage = !!(preview.thumb || preview.imageId) && !broken
  const showImage = hasImage && !!image
  const imageLabel = preview.title ?? preview.siteName ?? 'Abrir link'

  return (
    <div ref={ref} className="mt-1 max-w-[400px]">
      <div className="bg-surface-3/70 flex overflow-hidden rounded-lg">
        <span
          className="w-1 shrink-0"
          style={{ background: preview.themeColor ?? 'var(--color-accent)' }}
        />
        <div className="min-w-0 flex-1 p-2.5 pl-3">
          <div className="flex gap-3">
            <div className="min-w-0 flex-1">
              {preview.siteName && (
                <p className="text-muted truncate text-[11px] leading-tight">{preview.siteName}</p>
              )}
              {preview.title && (
                <ExternalLink
                  href={url}
                  className="text-accent mt-0.5 line-clamp-2 text-sm leading-snug font-semibold break-words hover:underline"
                >
                  {preview.title}
                </ExternalLink>
              )}
              {preview.description && (
                <p className="text-fg/80 mt-1 line-clamp-3 text-xs leading-snug break-words">
                  {preview.description}
                </p>
              )}
            </div>
            {!preview.large && showImage && (
              <ExternalLink href={url} className="shrink-0" label={imageLabel}>
                <img
                  src={image}
                  alt=""
                  draggable={false}
                  onError={() => setFailed(image)}
                  className="bg-surface-2 size-16 rounded-md object-cover"
                />
              </ExternalLink>
            )}
          </div>
          {preview.large && hasImage && (
            <ExternalLink
              href={url}
              label={imageLabel}
              className={cn(
                'bg-surface-2 group/preview relative mt-2 block aspect-video w-full overflow-hidden rounded-md',
                !preview.title && !preview.siteName && 'mt-0',
              )}
            >
              {showImage && (
                <img
                  src={image}
                  alt=""
                  draggable={false}
                  onError={() => setFailed(image)}
                  className="size-full object-cover"
                />
              )}
              {preview.video && (
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex size-12 items-center justify-center rounded-full bg-black/65 text-white transition-transform group-hover/preview:scale-110">
                    <Play className="ml-0.5 size-5 fill-current" />
                  </span>
                </span>
              )}
            </ExternalLink>
          )}
        </div>
      </div>
    </div>
  )
}
