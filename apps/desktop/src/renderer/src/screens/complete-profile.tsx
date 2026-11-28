import { ProfileEditor } from '@/components/profile-editor'
import { TitleBar } from '@/components/title-bar'
import { useAuth } from '@/stores/auth'

/** Right after the first sign-in: confirm the nickname and photo that came from the provider. */
export function CompleteProfileScreen() {
  const signOut = useAuth((s) => s.signOut)
  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <main className="flex-1 overflow-y-auto">
        <div className="animate-fade-in mx-auto flex w-full max-w-[560px] flex-col gap-6 px-8 py-12">
          <div className="flex flex-col gap-2">
            <span className="text-accent text-xs font-semibold tracking-wider uppercase">
              Quase lá
            </span>
            <h1 className="font-display text-3xl font-bold">Quem senta à mesa?</h1>
            <p className="text-muted text-sm leading-relaxed">
              Trouxemos o nome e a foto da sua conta. Ajuste como quiser: é assim que os outros vão
              te ver.
            </p>
          </div>
          <div className="border-border bg-surface rounded-3xl border p-7 shadow-2xl">
            <ProfileEditor onboarding />
          </div>
          <button
            type="button"
            className="text-muted hover:text-fg self-center text-sm underline-offset-2 hover:underline"
            onClick={() => void signOut()}
          >
            Entrar com outra conta
          </button>
        </div>
      </main>
    </div>
  )
}
