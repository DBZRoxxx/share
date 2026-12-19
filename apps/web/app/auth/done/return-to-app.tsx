'use client'

import { ExternalLink } from 'lucide-react'
import { useEffect } from 'react'

export function ReturnToApp({ deepLink, auto }: { deepLink: string; auto: boolean }) {
  useEffect(() => {
    if (!auto) return
    const timer = setTimeout(() => {
      // Drop the one-time code from the address first, so reopening or reloading
      // this tab later never sends an old code to the app again.
      const url = new URL(window.location.href)
      url.searchParams.delete('code')
      url.searchParams.set('sent', '1')
      window.history.replaceState(null, '', url)
      window.location.href = deepLink
    }, 200)
    return () => clearTimeout(timer)
  }, [deepLink, auto])

  return (
    <a
      href={deepLink}
      className="bg-accent hover:bg-accent-hover focus-visible:ring-accent focus-visible:ring-offset-surface text-accent-fg mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl font-semibold transition focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      <ExternalLink className="size-5" aria-hidden="true" />
      Voltar ao Tavernly
    </a>
  )
}
