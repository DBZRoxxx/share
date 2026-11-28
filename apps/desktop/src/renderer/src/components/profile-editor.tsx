import {
  AUTH_PROVIDERS,
  BIO_MAX,
  NICKNAME_MAX,
  nicknameSchema,
  PROFILE_STATUSES,
  STATUS_MESSAGE_MAX,
  type AuthProvider,
  type ProfileStatus,
} from '@share/shared'
import { Check, ImageUp, LogOut, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  PROVIDER_LABEL,
  ProviderLogo,
  STATUS_HINT,
  STATUS_LABEL,
  StatusDot,
} from '@/components/account-ui'
import { AvatarCropDialog } from '@/components/avatar-crop'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/primitives'
import { accountApi, AccountError } from '@/lib/account-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'

const count = (s: string) => Array.from(s).length

type Availability = { state: 'idle' | 'checking' | 'ok' } | { state: 'error'; message: string }

/** Debounced "is this nickname free?" against the server. */
function useNicknameCheck(value: string, current: string): Availability {
  const token = useAuth((s) => s.token)
  const trimmed = value.trim()
  const same = trimmed.toLowerCase() === current.toLowerCase()
  const local = nicknameSchema.safeParse(trimmed)
  const localError =
    same || local.success ? null : (local.error.issues[0]?.message ?? 'Nickname inválido')
  const [remote, setRemote] = useState<{
    value: string
    available: boolean
    error?: string
  } | null>(null)

  useEffect(() => {
    if (same || localError || !token) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      accountApi
        .nicknameAvailable(token, trimmed, controller.signal)
        .then((r) => setRemote({ value: trimmed, ...r }))
        .catch(() => undefined)
    }, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed, same, localError, token])

  if (same) return { state: 'idle' }
  if (localError) return { state: 'error', message: localError }
  if (!remote || remote.value !== trimmed) return { state: 'checking' }
  return remote.available
    ? { state: 'ok' }
    : { state: 'error', message: remote.error ?? 'Indisponível' }
}

/**
 * Photo, nickname, bio and status. Used by the "complete seu perfil" step
 * (`onboarding`) and by the "Você" tab of the settings.
 */
export function ProfileEditor({ onboarding = false }: { onboarding?: boolean }) {
  const profile = useAuth((s) => s.profile)
  const updateProfile = useAuth((s) => s.updateProfile)
  const uploadAvatar = useAuth((s) => s.uploadAvatar)
  const [nickname, setNickname] = useState(profile?.nickname ?? '')
  const [bio, setBio] = useState(profile?.bio ?? '')
  const [status, setStatus] = useState<ProfileStatus>(profile?.status ?? 'online')
  const [statusMessage, setStatusMessage] = useState(profile?.statusMessage ?? '')
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const nick = useNicknameCheck(nickname, profile?.nickname ?? '')

  if (!profile) return null

  const dirty =
    nickname.trim() !== profile.nickname ||
    bio.trim() !== profile.bio ||
    status !== profile.status ||
    statusMessage.trim() !== profile.statusMessage
  const canSave =
    (onboarding || dirty) &&
    nick.state !== 'error' &&
    nick.state !== 'checking' &&
    !!nickname.trim()

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSave) return
    setSaving(true)
    try {
      await updateProfile({
        nickname: nickname.trim(),
        bio: bio.trim(),
        status,
        statusMessage: statusMessage.trim(),
        ...(onboarding ? { onboarded: true } : {}),
      })
      if (!onboarding) toast.success('Perfil salvo')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível salvar.')
    } finally {
      setSaving(false)
    }
  }

  const upload = async (image: Blob) => {
    setCropFile(null)
    setUploading(true)
    try {
      await uploadAvatar(image)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível enviar a foto.')
    } finally {
      setUploading(false)
    }
  }

  const removePhoto = async () => {
    try {
      await updateProfile({ avatarUrl: null })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível remover a foto.')
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-5">
        <NameAvatar
          seed={profile.id}
          name={nickname || profile.nickname}
          src={profile.avatarUrl}
          size="lg"
        />
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <ImageUp /> {uploading ? 'Enviando…' : 'Enviar foto'}
            </Button>
            {profile.avatarUrl && (
              <Button type="button" variant="ghost" onClick={() => void removePhoto()}>
                <Trash2 /> Remover
              </Button>
            )}
          </div>
          <span className="text-muted text-xs">
            PNG, JPG ou WebP. Você ajusta o recorte redondo antes de enviar.
          </span>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) setCropFile(file)
            }}
          />
        </div>
      </div>

      <Field label="Nickname">
        <Input
          value={nickname}
          maxLength={NICKNAME_MAX + 10}
          onChange={(e) => setNickname(e.target.value)}
          aria-invalid={nick.state === 'error'}
          className={
            nick.state === 'error' ? 'border-danger focus:border-danger focus:ring-danger/30' : ''
          }
          autoFocus={onboarding}
        />
        <span className="flex justify-between gap-3 text-xs">
          <span
            className={cn(
              nick.state === 'error'
                ? 'text-danger'
                : nick.state === 'ok'
                  ? 'text-success'
                  : 'text-muted',
            )}
          >
            {nick.state === 'error'
              ? nick.message
              : nick.state === 'ok'
                ? 'Disponível'
                : nick.state === 'checking'
                  ? 'Verificando…'
                  : 'Seus amigos te encontram por este nome.'}
          </span>
          <span
            className={cn('text-muted', count(nickname.trim()) > NICKNAME_MAX && 'text-danger')}
          >
            {count(nickname.trim())}/{NICKNAME_MAX}
          </span>
        </span>
      </Field>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">
          Bio {onboarding && <span className="text-muted font-normal">(opcional)</span>}
        </span>
        <textarea
          value={bio}
          rows={3}
          maxLength={BIO_MAX}
          onChange={(e) => setBio(e.target.value)}
          placeholder="Que tipo de jogador você é? Sistemas favoritos, horários…"
          className="border-border bg-surface-2 text-fg placeholder:text-muted focus:border-accent focus:ring-accent/30 w-full resize-none rounded-xl border px-3 py-2.5 text-sm outline-none focus:ring-2"
        />
        <span className="text-muted self-end text-xs">
          {count(bio)}/{BIO_MAX}
        </span>
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Status</legend>
        <div className="grid grid-cols-3 gap-2">
          {PROFILE_STATUSES.map((s) => (
            <label
              key={s}
              className={cn(
                'flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors',
                status === s ? 'border-accent bg-accent/10' : 'border-border hover:bg-surface-2',
              )}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="radio"
                  name="profile-status"
                  value={s}
                  checked={status === s}
                  onChange={() => setStatus(s)}
                  className="sr-only"
                />
                <StatusDot status={s} />
                {STATUS_LABEL[s]}
              </span>
              <span className="text-muted text-xs leading-snug">{STATUS_HINT[s]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {!onboarding && (
        <Field label="Mensagem de status" hint="Opcional. Ex.: Preparando a ficha para sábado">
          <Input
            value={statusMessage}
            maxLength={STATUS_MESSAGE_MAX}
            onChange={(e) => setStatusMessage(e.target.value)}
          />
        </Field>
      )}

      <Button type="submit" variant="primary" size="lg" disabled={!canSave || saving}>
        <Check /> {onboarding ? 'Sentar à mesa' : saving ? 'Salvando…' : 'Salvar perfil'}
      </Button>

      <AvatarCropDialog
        file={cropFile}
        onCancel={() => setCropFile(null)}
        onDone={(b) => void upload(b)}
      />
    </form>
  )
}

/** Google/Discord linked to the account, plus sign out. */
export function ConnectedAccounts() {
  const providers = useAuth((s) => s.providers)
  const pending = useAuth((s) => s.pending)
  const linkProvider = useAuth((s) => s.linkProvider)
  const unlinkProvider = useAuth((s) => s.unlinkProvider)
  const signOut = useAuth((s) => s.signOut)

  const run = (fn: () => Promise<void>) =>
    fn().catch((error: unknown) =>
      toast.error(
        error instanceof AccountError || error instanceof Error ? error.message : String(error),
      ),
    )

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">Contas conectadas</h3>
      {AUTH_PROVIDERS.map((p: AuthProvider) => {
        const linked = providers.includes(p)
        return (
          <div
            key={p}
            className="border-border flex items-center gap-3 rounded-xl border px-4 py-3"
          >
            <span
              className={cn(
                'flex size-9 items-center justify-center rounded-lg',
                p === 'discord' ? 'bg-[#5865F2] text-white' : 'bg-white',
              )}
            >
              <ProviderLogo provider={p} />
            </span>
            <span className="flex-1 text-sm">
              <strong className="font-semibold">{PROVIDER_LABEL[p]}</strong>
              <br />
              <span className="text-muted">{linked ? 'Conectada' : 'Não conectada'}</span>
            </span>
            {linked ? (
              <Button
                variant="outline"
                size="sm"
                disabled={providers.length <= 1}
                title={providers.length <= 1 ? 'É a única forma de entrar na sua conta' : undefined}
                onClick={() => void run(() => unlinkProvider(p))}
              >
                Desvincular
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={!!pending}
                onClick={() => void run(() => linkProvider(p))}
              >
                {pending === p ? 'Esperando o navegador…' : 'Vincular'}
              </Button>
            )}
          </div>
        )
      })}
      <p className="text-muted text-xs">
        Mantenha pelo menos uma conta conectada para conseguir entrar.
      </p>
      <Button variant="ghost" className="text-danger self-start" onClick={() => void signOut()}>
        <LogOut /> Sair da conta
      </Button>
    </section>
  )
}
