import { cn } from '@/lib/utils'

/**
 * The Tavernly app icon: a tavern's arched door with a flame inside, on dark
 * wood. Same drawing as build/icon.png (scripts/generate-icons.mjs).
 */
export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="15" fill="#2a1e14" />
      <path d="M19 52V31a13 13 0 0 1 26 0v21z" fill="#e0a43a" />
      <path
        d="M32 49c-4.5 0-7-3-7-6.8 0-4.4 4.2-6.4 4.6-11.2 3 2 4.8 4.6 4.4 7.4 1.6-1 2.4-2.4 2.4-4.2 2.4 2.4 3.1 5.2 3.1 7.8 0 4-3.1 7-7.5 7z"
        fill="#2a1e10"
      />
      <path d="M13 52.5h38" stroke="#b8693a" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/** The name as a wordmark, in the brand's display face. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cn('font-display font-bold', className)}>Tavernly</span>
}
