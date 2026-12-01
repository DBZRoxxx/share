import {
  PORTAL_DESCRIPTION_MAX,
  PORTAL_NAME_MAX,
  PORTAL_TEMPLATES,
  portalNameSchema,
  type JoinMode,
  type PortalTemplate,
} from '@share/shared/portal'
import { ArrowLeft, Hash, Hourglass, ImagePlus, Loader2, Volume2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { AvatarCropDialog } from '@/components/avatar-crop'
import { PORTAL_HUES, PortalIcon } from '@/components/portal-icon'
import { PortalRail } from '@/components/portal-rail'
import { TitleBar } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'

const length = (v: string) => Array.from(v).length

/**
 * "Novo Portal": name, icon, a starting set of channels and who can join.
 * The Portais waiting for an admin show on top. Invites open from their link.
 */
export function NewPortalScreen() {
  const goPortals = useNav((s) => s.goPortals)
  const hasPortals = usePortals((s) => s.portals.length > 0)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [hue, setHue] = useState<number>(PORTAL_HUES[0])
  const [template, setTemplate] = useState<PortalTemplate>('grupo')
  const [joinMode, setJoinMode] = useState<JoinMode>('invite')
  const [cropping, setCropping] = useState<File | null>(null)
  const [icon, setIcon] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const iconUrl = useMemo(() => (icon ? URL.createObjectURL(icon) : null), [icon])
  useEffect(() => () => void (iconUrl && URL.revokeObjectURL(iconUrl)), [iconUrl])

  const parsedName = portalNameSchema.safeParse(name)
  const nameError = name && !parsedName.success ? parsedName.error.issues[0]?.message : null
  const canCreate = parsedName.success && length(description) <= PORTAL_DESCRIPTION_MAX && !busy
  const shownName = name.trim() || 'Seu Portal'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canCreate) return
    setBusy(true)
    try {
      let { portal } = await portalApi.create({
        name: name.trim(),
        description: description.trim(),
        iconHue: hue,
        template,
        joinMode,
      })
      if (icon) {
        try {
          portal = (await portalApi.uploadIcon(portal.id, icon)).portal
        } catch (error) {
          toast.error('O Portal foi criado, mas o ícone não subiu.', {
            description: error instanceof Error ? error.message : undefined,
          })
        }
      }
      usePortals.getState().upsert(portal)
      useNav.getState().openPortal(portal.id, portal.channels.find((c) => c.kind === 'text')?.id)
      toast.success('Portal criado. Agora é só convidar o grupo.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para criar o Portal.')
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <PortalRail />
        <main className="flex-1 overflow-y-auto">
          <PendingPortals />
          <form
            onSubmit={(e) => void submit(e)}
            className="mx-auto grid w-full max-w-5xl gap-10 px-8 py-8 lg:grid-cols-[1fr_320px]"
          >
            <div className="flex flex-col gap-7">
              <div>
                {hasPortals && (
                  <button
                    type="button"
                    onClick={goPortals}
                    className="text-muted hover:text-fg mb-4 flex items-center gap-1.5 text-sm"
                  >
                    <ArrowLeft className="size-4" /> Cancelar
                  </button>
                )}
                <h1 className="font-display text-3xl font-bold">Novo Portal</h1>
                <p className="text-muted mt-1 text-sm">
                  Um lugar para o seu grupo conversar, se ver e, quando quiser, jogar.
                </p>
              </div>

              <div className="flex items-center gap-5">
                <PortalIcon name={shownName} iconUrl={iconUrl} hue={hue} size="xl" />
                <div className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={() => fileInput.current?.click()}>
                      <ImagePlus /> {icon ? 'Trocar imagem' : 'Enviar imagem'}
                    </Button>
                    {icon && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setIcon(null)}>
                        <X /> Tirar
                      </Button>
                    )}
                  </div>
                  <p className="text-muted text-xs">
                    PNG ou JPG, recorte redondo. Ou escolha uma cor:
                  </p>
                  <div className="flex gap-1.5" role="radiogroup" aria-label="Cor do ícone">
                    {PORTAL_HUES.map((h) => (
                      <button
                        key={h}
                        type="button"
                        role="radio"
                        aria-checked={hue === h}
                        aria-label={`Cor ${h}`}
                        onClick={() => setHue(h)}
                        className={cn(
                          'size-6 rounded-full ring-offset-2 ring-offset-[var(--color-bg)] transition',
                          hue === h ? 'ring-accent ring-2' : 'hover:scale-110',
                        )}
                        style={{ background: `hsl(${h} 40% 32%)` }}
                      />
                    ))}
                  </div>
                </div>
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) setCropping(file)
                  }}
                />
              </div>

              <Field
                label="Nome do Portal"
                hint={
                  <span className={cn(nameError && 'text-danger')}>
                    {nameError ?? `${length(name)}/${PORTAL_NAME_MAX}`}
                  </span>
                }
              >
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Taverna do Corvo"
                  maxLength={PORTAL_NAME_MAX + 10}
                  autoFocus
                />
              </Field>

              <Field
                label="Descrição (opcional)"
                hint={`${length(description)}/${PORTAL_DESCRIPTION_MAX}`}
              >
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Uma história curta por semana. Ninguém precisa conhecer o sistema."
                  className="border-border bg-surface-2 text-fg placeholder:text-muted hover:border-surface-3 focus:border-accent focus:ring-accent/30 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2"
                />
              </Field>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Começar com</legend>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(Object.keys(PORTAL_TEMPLATES) as PortalTemplate[]).map((key) => (
                    <Choice
                      key={key}
                      name="template"
                      checked={template === key}
                      onChange={() => setTemplate(key)}
                      title={PORTAL_TEMPLATES[key].label}
                      hint={PORTAL_TEMPLATES[key].hint}
                    />
                  ))}
                </div>
                <p className="text-muted text-xs">
                  É só um ponto de partida. Canais podem ser criados, renomeados ou apagados depois.
                </p>
              </fieldset>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Quem pode entrar</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Choice
                    name="join"
                    checked={joinMode === 'invite'}
                    onChange={() => setJoinMode('invite')}
                    title="Só quem tiver convite"
                    hint="Você gera links de convite logo depois de criar"
                  />
                  <Choice
                    name="join"
                    checked={joinMode === 'approval'}
                    onChange={() => setJoinMode('approval')}
                    title="Convite com aprovação"
                    hint="Um admin aceita cada pessoa antes de ela entrar"
                  />
                </div>
              </fieldset>
            </div>

            <aside className="flex flex-col gap-4 lg:sticky lg:top-10 lg:self-start">
              <p className="text-muted text-xs font-semibold tracking-widest uppercase">
                Como vai ficar
              </p>
              <div className="border-border bg-surface overflow-hidden rounded-2xl border">
                <div className="border-border flex items-center gap-3 border-b p-4">
                  <PortalIcon name={shownName} iconUrl={iconUrl} hue={hue} />
                  <div className="min-w-0">
                    <p className="font-display truncate font-bold">{shownName}</p>
                    <p className="text-muted text-xs">1 membro · você</p>
                  </div>
                </div>
                <PreviewSection label="Texto">
                  {PORTAL_TEMPLATES[template].channels
                    .filter((c) => c.kind === 'text')
                    .map((c) => (
                      <PreviewChannel key={c.name} icon={<Hash />} name={c.name} />
                    ))}
                </PreviewSection>
                <PreviewSection label="Voz">
                  {PORTAL_TEMPLATES[template].channels
                    .filter((c) => c.kind === 'voice')
                    .map((c) => (
                      <PreviewChannel key={c.name} icon={<Volume2 />} name={c.name} />
                    ))}
                </PreviewSection>
                <PreviewSection label="Mesas">
                  <p className="text-muted px-2 pb-3 text-xs">
                    Nenhuma mesa ainda. Quando quiserem jogar, criem uma e escolham os sistemas.
                  </p>
                </PreviewSection>
              </div>
              <p className="text-muted text-sm">
                Você será <strong className="text-fg">Admin do Portal</strong>. O próximo passo é
                convidar o grupo.
              </p>
              <Button type="submit" variant="primary" size="lg" disabled={!canCreate}>
                {busy && <Loader2 className="animate-spin" />} Criar Portal
              </Button>
            </aside>
          </form>
        </main>
      </div>

      <AvatarCropDialog
        file={cropping}
        onCancel={() => setCropping(null)}
        onDone={(image) => {
          setCropping(null)
          setIcon(image)
        }}
      />
    </div>
  )
}

/** Portais the user asked to join, waiting for an admin. */
function PendingPortals() {
  const pending = usePortals((s) => s.pending)
  if (!pending.length) return null
  return (
    <section
      aria-label="Aguardando aprovação"
      className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-8 pt-8"
    >
      <h2 className="text-muted text-xs font-semibold tracking-widest uppercase">
        Aguardando aprovação
      </h2>
      {pending.map((p) => (
        <span
          key={p.id}
          className="border-border bg-surface flex items-center gap-2 rounded-xl border px-2.5 py-1.5"
        >
          <PortalIcon name={p.name} iconUrl={p.iconUrl} hue={p.iconHue} size="sm" />
          <span className="text-sm font-medium">{p.name}</span>
          <Hourglass className="text-muted size-4" aria-label="Esperando um admin" />
        </span>
      ))}
    </section>
  )
}

function Choice({
  name,
  checked,
  onChange,
  title,
  hint,
}: {
  name: string
  checked: boolean
  onChange: () => void
  title: string
  hint: string
}) {
  return (
    <label
      className={cn(
        'border-border bg-surface hover:bg-surface-2 flex cursor-pointer flex-col gap-1 rounded-xl border p-3 transition-colors',
        checked && 'border-accent bg-accent/10 hover:bg-accent/10',
      )}
    >
      <span className="flex items-center gap-2 text-sm font-medium">
        <input
          type="radio"
          name={name}
          checked={checked}
          onChange={onChange}
          className="accent-[var(--color-accent)]"
        />
        {title}
      </span>
      <span className="text-muted text-xs">{hint}</span>
    </label>
  )
}

function PreviewSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-2 pt-3">
      <p className="text-muted px-2 pb-1 text-[11px] font-semibold tracking-widest uppercase">
        {label}
      </p>
      {children}
    </div>
  )
}

function PreviewChannel({ icon, name }: { icon: React.ReactNode; name: string }) {
  return (
    <p className="text-muted flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm [&_svg]:size-4">
      {icon} {name}
    </p>
  )
}
