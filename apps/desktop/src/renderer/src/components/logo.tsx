export function Logo({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="share-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f0c674" />
          <stop offset="1" stopColor="#c47f1f" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#share-logo)" />
      <rect
        x="13"
        y="17"
        width="38"
        height="25"
        rx="4"
        fill="none"
        stroke="#1a120a"
        strokeWidth="4"
      />
      <path d="M24 49h16" stroke="#1a120a" strokeWidth="4" strokeLinecap="round" />
      <path d="M28 25l9 4.5-9 4.5z" fill="#1a120a" />
    </svg>
  )
}
