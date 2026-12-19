import {
  AUTH_ERROR_MESSAGES,
  authDeepLink,
  isAuthScheme,
  type AuthErrorCode,
  type AuthScheme,
} from '@share/shared'
import type { Metadata } from 'next'
import { Logo } from '@/components/logo'
import { ReturnToApp } from './return-to-app'

export const metadata: Metadata = {
  title: 'Login no Tavernly',
  robots: { index: false },
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/**
 * The end of the browser part of sign-in: hands the one-time login code (or
 * the error) back to the desktop app through the share:// link.
 */
export default async function AuthDonePage({ searchParams }: Props) {
  const params = await searchParams
  const appParam = first(params.app)
  const app: AuthScheme = isAuthScheme(appParam) ? appParam : 'share'
  const code = first(params.code)
  if (!code && first(params.sent) === '1') return <SentPage />
  const errorParam = first(params.error) ?? null
  const error =
    !code || !/^[A-Za-z0-9_-]{20,128}$/.test(code)
      ? ((errorParam && errorParam in AUTH_ERROR_MESSAGES
          ? errorParam
          : 'link_expired') as AuthErrorCode)
      : null

  const deepLink = error ? authDeepLink(app, { error }) : authDeepLink(app, { code: code! })

  return (
    <Card>
      {error ? (
        <>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Não deu para entrar</h1>
          <p className="text-muted mt-3 text-sm">{AUTH_ERROR_MESSAGES[error]}</p>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">Tudo certo!</h1>
          <p className="text-muted mt-3 text-sm">
            Você já pode voltar ao Tavernly. Se o app não abrir sozinho, clique no botão abaixo.
          </p>
        </>
      )}
      <ReturnToApp deepLink={deepLink} auto={!error} />
      <p className="text-muted mt-6 text-xs">Pode fechar esta aba depois.</p>
    </Card>
  )
}

/** The same tab after the code went to the app; it no longer holds the code. */
function SentPage() {
  return (
    <Card>
      <h1 className="mt-5 text-2xl font-bold tracking-tight">Tudo certo!</h1>
      <p className="text-muted mt-3 text-sm">
        O login já foi enviado ao Tavernly. Pode fechar esta aba.
      </p>
    </Card>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-6 py-16">
      <div className="border-border bg-surface w-full max-w-md rounded-3xl border p-8 text-center shadow-2xl shadow-black/40">
        <Logo className="mx-auto size-14" />
        {children}
      </div>
    </main>
  )
}
