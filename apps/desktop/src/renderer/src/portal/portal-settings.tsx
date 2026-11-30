import {
  PORTAL_DESCRIPTION_MAX,
  PORTAL_NAME_MAX,
  portalNameSchema,
  type PortalMember,
  type PortalSummary,
  type PortalUpdate,
} from '@share/shared/portal'
import { Check, Crown, ImagePlus, Loader2, ShieldMinus, ShieldPlus, UserX, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { AvatarCropDialog } from '@/components/avatar-crop'
import { PORTAL_HUES, PortalIcon } from '@/components/portal-icon'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { useAuth } from '@/stores/auth'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { usePortalUi, type SettingsTab } from './portal-ui'

/** Portal settings for admins: the Portal itself, its members, deleting it. */
export function PortalSettingsDialog({ portal }: { portal: PortalSummary }) {
  const tab = usePortalUi((s) => s.settingsTab)
  const me = useAuth((s) => s.profile?.id)
  const close = () => usePortalUi.getState().set({ settingsTab: null })
  return (
    <Dialog open={!!tab} onOpenChange={(o) => !o && close()}>
      {tab && (
        <DialogContent
          title="Configurações do Portal"
          description={portal.name}
          className="h-[min(640px,calc(100vh-4rem))] w-[min(640px,calc(100vw-2rem))]"
        >
          <Tabs
            value={tab}
            onValueChange={(v) => usePortalUi.getState().set({ settingsTab: v as SettingsTab })}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList className="mx-6 mb-4 self-start">
              <TabsTrigger value="general">Geral</TabsTrigger>
              <TabsTrigger value="members">Membros</TabsTrigger>
              {portal.ownerId === me && <TabsTrigger value="danger">Apagar</TabsTrigger>}
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
              <TabsContent value="general">
                <General portal={portal} />
              </TabsContent>
              <TabsContent value="members">
                <Members portal={portal} />
              </TabsContent>
              <TabsContent value="danger">
                <Danger portal={portal} onDone={close} />
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      )}
    </Dialog>
  )
}

function General({ portal }: { portal: PortalSummary }) {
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
            { value: 'approval', label: 'Convite com aprovação de um admin' },
          ]}
        />
      </Field>
      <Field label="Quem pode convidar">
        <Select
          value={portal.invitePolicy}
          onValueChange={(v) => void save({ invitePolicy: v as PortalSummary['invitePolicy'] })}
          options={[
            { value: 'admins', label: 'Só admins' },
            { value: 'members', label: 'Qualquer membro' },
          ]}
        />
      </Field>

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

function Members({ portal }: { portal: PortalSummary }) {
  const members = usePortals((s) => s.members[portal.id])
  const me = useAuth((s) => s.profile?.id)
  if (!members) return <p className="text-muted text-sm">Carregando…</p>
  const pending = members.filter((m) => m.pending)
  const active = members.filter((m) => !m.pending)

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      await usePortals.getState().loadMembers(portal.id)
      await usePortals.getState().refreshPortal(portal.id)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu certo.')
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {pending.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-muted text-xs font-semibold tracking-widest uppercase">
            Pedidos para entrar — {pending.length}
          </h3>
          {pending.map((m) => (
            <MemberRow key={m.userId} member={m}>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void act(() => portalApi.approve(portal.id, m.userId))}
              >
                <Check /> Aceitar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void act(() => portalApi.removeMember(portal.id, m.userId))}
              >
                <X /> Recusar
              </Button>
            </MemberRow>
          ))}
        </section>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="text-muted text-xs font-semibold tracking-widest uppercase">
          Membros — {active.length}
        </h3>
        {active.map((m) => (
          <MemberRow key={m.userId} member={m}>
            {m.owner ? (
              <span className="text-accent flex items-center gap-1 text-xs">
                <Crown className="size-3.5" /> Dono
              </span>
            ) : m.userId === me ? (
              <span className="text-muted text-xs">
                Você · {m.role === 'admin' ? 'Admin' : 'Membro'}
              </span>
            ) : (
              <>
                {m.role === 'admin' ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void act(() => portalApi.setRole(portal.id, m.userId, 'member'))}
                  >
                    <ShieldMinus /> Tirar admin
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void act(() => portalApi.setRole(portal.id, m.userId, 'admin'))}
                  >
                    <ShieldPlus /> Dar admin
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-danger"
                  onClick={() => {
                    if (window.confirm(`Remover ${m.nickname} do Portal?`)) {
                      void act(() => portalApi.removeMember(portal.id, m.userId))
                    }
                  }}
                >
                  <UserX /> Remover
                </Button>
              </>
            )}
          </MemberRow>
        ))}
      </section>
    </div>
  )
}

function MemberRow({ member, children }: { member: PortalMember; children: React.ReactNode }) {
  return (
    <div className="border-border flex items-center gap-3 rounded-xl border px-3 py-2">
      <NameAvatar seed={member.userId} name={member.nickname} size="sm" src={member.avatarUrl} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{member.nickname}</span>
        {member.role === 'admin' && !member.pending && (
          <span className="text-accent text-[11px] font-semibold tracking-wide">ADMIN</span>
        )}
      </span>
      <div className="flex items-center gap-1">{children}</div>
    </div>
  )
}

function Danger({ portal, onDone }: { portal: PortalSummary; onDone: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    setBusy(true)
    try {
      await portalApi.remove(portal.id)
      if (useCall.getState().target?.portalId === portal.id) useCall.getState().leave()
      usePortals.getState().drop(portal.id)
      onDone()
      useNav.getState().goPortals()
      toast(`O Portal “${portal.name}” foi apagado.`, { id: `portal-deleted-${portal.id}` })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para apagar.')
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Apagar o Portal tira todos os membros e apaga para sempre os canais, as mensagens e os
        arquivos. Não dá para desfazer.
      </p>
      <Field label={`Digite “${portal.name}” para confirmar`}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <Button
        variant="danger"
        className="self-start"
        disabled={typed.trim() !== portal.name || busy}
        onClick={() => void remove()}
      >
        {busy && <Loader2 className="animate-spin" />} Apagar o Portal
      </Button>
    </div>
  )
}
