import type { AuthProvider } from '@share/shared'
import { Dices, Mic, Users } from 'lucide-react'
import { toast } from 'sonner'
import { ProviderButton } from '@/components/account-ui'
import { TitleBar } from '@/components/title-bar'
import { useAuth } from '@/stores/auth'

/** Discord first: most tabletop groups already live there. */
const PROVIDERS: AuthProvider[] = ['discord', 'google']

const FEATURES = [
  {
    icon: Dices,
    title: 'Dados à vista de todos',
    text: 'Rolagens que a mesa inteira vê acontecer.',
  },
  { icon: Users, title: 'Seu grupo, seu Portal', text: 'Conversa, voz e mesas no mesmo lugar.' },
  { icon: Mic, title: 'Voz limpa', text: 'Supressão de ruído por IA, sem perder o tom da voz.' },
]

/** First screen when signed out: accounts come only from Google or Discord. */
export function LoginScreen() {
  const pending = useAuth((s) => s.pending)
  const error = useAuth((s) => s.error)
  const signIn = useAuth((s) => s.signIn)

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <main className="flex-1 overflow-y-auto">
        <div className="animate-fade-in mx-auto flex w-full max-w-[1100px] flex-wrap items-center gap-12 px-8 py-14">
          <section className="flex flex-[1_1_380px] flex-col gap-7">
            <h1 className="font-display text-4xl leading-tight font-bold">Puxe uma cadeira.</h1>
            <p className="text-muted max-w-md text-[17px] leading-relaxed">
              Converse, chame o grupo para a voz e, quando quiserem jogar, abram uma mesa com fichas
              e dados.
            </p>
            <ul className="flex flex-col gap-4">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex items-start gap-3.5">
                  <span className="border-border bg-surface-2 text-accent flex size-10 shrink-0 items-center justify-center rounded-xl border">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="flex flex-col">
                    <strong className="text-[15px] font-semibold">{title}</strong>
                    <span className="text-muted text-sm">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="login-title"
            className="border-border bg-surface flex flex-[1_1_380px] flex-col gap-5 rounded-3xl border p-8 shadow-2xl"
          >
            <h2 id="login-title" className="font-display text-2xl font-bold">
              Entre com a conta que você já usa
            </h2>
            <p className="text-muted text-sm leading-relaxed">
              No primeiro acesso, sua conta do Tavernly é criada na hora. O navegador abre para você
              confirmar e depois devolve você para cá.
            </p>
            <div className="flex flex-col gap-3">
              {PROVIDERS.map((p) => (
                <ProviderButton
                  key={p}
                  provider={p}
                  busy={pending === p}
                  disabled={!!pending && pending !== p}
                  onClick={() =>
                    void signIn(p).catch((e: unknown) =>
                      toast.error(e instanceof Error ? e.message : String(e)),
                    )
                  }
                />
              ))}
            </div>
            {error && (
              <p role="alert" className="text-danger text-sm">
                {error}
              </p>
            )}
            {pending && (
              <button
                type="button"
                className="text-muted hover:text-fg self-start text-sm underline-offset-2 hover:underline"
                onClick={() => useAuth.setState({ pending: null })}
              >
                O navegador não abriu? Tentar de novo
              </button>
            )}
            <p className="text-muted text-xs leading-relaxed">
              O Tavernly não tem senha própria: você entra sempre pelo Discord ou pelo Google.
              Depois dá para conectar a outra conta no seu perfil.
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
