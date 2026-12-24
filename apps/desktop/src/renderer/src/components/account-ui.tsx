import type { AuthProvider, ProfileStatus } from '@share/shared'
import { cn } from '@/lib/utils'

/** Status shown by shape and color, never color alone. */
export const STATUS_LABEL: Record<ProfileStatus, string> = {
  online: 'Online',
  ocupado: 'Ocupado',
  offline: 'Offline',
}

export const STATUS_HINT: Record<ProfileStatus, string> = {
  online: 'Aparece disponível para os outros.',
  ocupado: 'Silencia as notificações (chamadas e entradas/saídas da call ainda tocam).',
  offline:
    'Você aparece offline e as notificações ficam em silêncio (exceto entradas/saídas da call).',
}

export function StatusDot({
  status,
  className,
  ringClassName = 'border-surface',
}: {
  status: ProfileStatus
  className?: string
  /** Border matching the background the dot sits on. */
  ringClassName?: string
}) {
  return (
    <span
      role="img"
      aria-label={STATUS_LABEL[status]}
      className={cn(
        'inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border-2',
        ringClassName,
        status === 'online' && 'bg-success',
        status === 'ocupado' && 'bg-warning',
        status === 'offline' && 'bg-transparent shadow-[inset_0_0_0_2px_var(--color-muted)]',
        className,
      )}
    >
      {status === 'ocupado' && <span className="bg-surface h-0.5 w-1.5 rounded-full" />}
    </span>
  )
}

export const PROVIDER_LABEL: Record<AuthProvider, string> = { google: 'Google', discord: 'Discord' }

export function ProviderLogo({
  provider,
  className,
}: {
  provider: AuthProvider
  className?: string
}) {
  if (provider === 'discord') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className={cn('size-5', className)}
      >
        <path d="M20.3 4.4a19.8 19.8 0 00-4.9-1.5l-.7 1.3a18 18 0 00-5.4 0L8.6 2.9a19.7 19.7 0 00-4.9 1.5C.5 9-.3 13.6.1 18.1A19.9 19.9 0 006.1 21l1.3-2a12.9 12.9 0 01-1.9-.9l.4-.3a14.2 14.2 0 0012.2 0l.4.3a12.3 12.3 0 01-1.9.9l1.3 2a19.8 19.8 0 006-3c.5-5.2-.8-9.7-3.6-13.6zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={cn('size-5', className)}>
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2c-2 1.5-4.5 2.4-7.2 2.4-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"
      />
    </svg>
  )
}

/** "Continuar com Discord / Google", in each provider's own button colors. */
export function ProviderButton({
  provider,
  busy,
  disabled,
  onClick,
}: {
  provider: AuthProvider
  busy?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'focus-visible:ring-accent focus-visible:ring-offset-surface inline-flex h-12 w-full items-center justify-center gap-3 rounded-xl text-[15px] font-semibold transition focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60',
        provider === 'discord'
          ? 'bg-[#5865F2] text-white hover:bg-[#4752c4]'
          : 'border border-[#dadce0] bg-white text-[#1f1f1f] hover:bg-[#f2f2f2]',
      )}
    >
      <ProviderLogo provider={provider} />
      {busy ? 'Esperando o navegador…' : `Continuar com ${PROVIDER_LABEL[provider]}`}
    </button>
  )
}
