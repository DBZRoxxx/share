import {
  PORTAL_DESCRIPTION_MAX,
  PORTAL_NAME_MAX,
  portalNameSchema,
  type PortalSummary,
  type PortalUpdate,
} from '@share/shared/portal'
import { ImagePlus, Loader2, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AvatarCropDialog } from '@/components/avatar-crop'
import { PORTAL_HUES, PortalIcon } from '@/components/portal-icon'
import { Button } from '@/components/ui/button'
import { Field, Input, Select } from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { usePortals } from '@/stores/portals'
import { usePortalUi } from '../portal-ui'

/** Perfil do Portal: icon, name, description and who can join. Needs Gerenciar Portal. */
export function GeneralSection({ portal }: { portal: PortalSummary }) {
  const [name, setName] = useState(portal.name)
  const [description, setDescription] = useState(portal.description)
  const [busy, setBusy] = useState(false)
  const [cropping, setCropping] = useState<File | null>(null)
  const parsed = portalNameSchema.safeParse(name)
  const dirty = name !== portal.name || description !== portal.description

  const save = async (update: PortalUpdate) => {
    setBusy(true)
    try {
      const res = await portalApi.update(portal.id, update)
      usePortals.getState().upsert(res.portal)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  const uploadIcon = async (image: Blob) => {
    setBusy(true)
    try {
      const res = await portalApi.uploadIcon(portal.id, image)
      usePortals.getState().upsert(res.portal)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para enviar o ícone.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <PortalIcon name={portal.name} iconUrl={portal.iconUrl} hue={portal.iconHue} size="xl" />
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button size="sm" asChild>
              <label className="cursor-pointer">
                <ImagePlus /> {portal.iconUrl ? 'Trocar imagem' : 'Enviar imagem'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) setCropping(file)
                  }}
                />
              </label>
            </Button>
            {portal.iconUrl && (
              <Button size="sm" variant="ghost" onClick={() => void save({ iconUrl: null })}>
                <X /> Tirar
              </Button>
            )}
          </div>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Cor do ícone">
            {PORTAL_HUES.map((h) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={portal.iconHue === h}
                aria-label={`Cor ${h}`}
                onClick={() => void save({ iconHue: h })}
                className={cn(
                  'size-6 rounded-full ring-offset-2 ring-offset-[var(--color-surface)] transition',
                  portal.iconHue === h ? 'ring-accent ring-2' : 'hover:scale-110',
                )}
                style={{ background: `hsl(${h} 40% 32%)` }}
              />
            ))}
          </div>
        </div>
      </div>

      <Field label="Nome" hint={`${Array.from(name).length}/${PORTAL_NAME_MAX}`}>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Descrição" hint={`${Array.from(description).length}/${PORTAL_DESCRIPTION_MAX}`}>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="border-border bg-surface-2 text-fg focus:border-accent focus:ring-accent/30 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none focus:ring-2"
        />
      </Field>
      {dirty && (
        <Button
          variant="primary"
          className="self-start"
          disabled={!parsed.success || busy}
          onClick={() => void save({ name: name.trim(), description: description.trim() })}
        >
          {busy && <Loader2 className="animate-spin" />} Salvar
        </Button>
      )}

      <Field label="Quem pode entrar">
        <Select
          value={portal.joinMode}
          onValueChange={(v) => void save({ joinMode: v as PortalSummary['joinMode'] })}
          options={[
            { value: 'invite', label: 'Só quem tiver convite' },
            { value: 'approval', label: 'Convite com aprovação (Aprovar entradas)' },
          ]}
        />
      </Field>
      <p className="text-muted text-xs">
        Quem pode convidar, aprovar entradas e o resto se define nas{' '}
        <button
          type="button"
          className="text-accent hover:underline"
          onClick={() => usePortalUi.getState().set({ settingsTab: 'classes', classId: null })}
        >
          Classes
        </button>
        .
      </p>

      <AvatarCropDialog
        file={cropping}
        onCancel={() => setCropping(null)}
        onDone={(image) => {
          setCropping(null)
          void uploadIcon(image)
        }}
      />
    </div>
  )
}
