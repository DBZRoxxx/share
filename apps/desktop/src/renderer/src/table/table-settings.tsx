import {
  canAdminTable,
  canRunTable,
  DEFAULT_MESTRE_LABEL,
  MESTRE_LABEL_MAX,
  seatPlace,
  TABLE_SEATS_MAX,
  SCENE_CAPTION_MAX,
  TABLE_SYSTEM_IDS,
  TABLE_SYSTEMS,
  TAG_LABEL,
  type TableDetail,
  type TableSystem,
  type TableTag,
} from '@share/shared/table'
import { Check, ImagePlus, Loader2, Trash2, UserX, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { usePortalUi } from '@/portal/portal-ui'
import { NameAvatar } from '@/room/media-tile'
import { useCall } from '@/stores/call'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { FoundrySettings } from '@/foundry/foundry-settings'
import { TableSheets } from '@/sheets/table-sheets'
import { useTables } from '@/stores/tables'

const save = (p: Promise<TableDetail>) =>
  p
    .then((d) => {
      useTables.getState().set(d)
      return d
    })
    .catch((e: unknown) => {
      toast.error(e instanceof Error ? e.message : 'Não deu certo.')
      return null
    })

/** Configurar a mesa: members and tags, systems, the next session, the scene. */
export function TableSettingsDialog({ table }: { table: TableDetail }) {
  const open = usePortalUi((s) => s.tableSettings === table.channelId)
  const portalRole = usePortals((s) => s.portals.find((p) => p.id === table.portalId)?.role)
  const close = () => usePortalUi.getState().set({ tableSettings: null })
  const admin = canAdminTable(table.me)
  const runs = canRunTable(table.me)
  const mayDelete = admin || portalRole === 'admin'
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      {open && (
        <DialogContent
          title="Configurar a mesa"
          description={table.name}
          className="h-[min(640px,calc(100vh-4rem))] w-[min(640px,calc(100vw-2rem))]"
        >
          <Tabs defaultValue="members" className="flex min-h-0 flex-1 flex-col">
            <TabsList className="mx-6 mb-4 self-start">
              <TabsTrigger value="members">Membros</TabsTrigger>
              {runs && <TabsTrigger value="systems">Sistemas e fichas</TabsTrigger>}
              {runs && <TabsTrigger value="foundry">Foundry</TabsTrigger>}
              {runs && <TabsTrigger value="session">Sessão</TabsTrigger>}
              {runs && <TabsTrigger value="scene">Cena</TabsTrigger>}
              {mayDelete && <TabsTrigger value="danger">Apagar</TabsTrigger>}
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
              <TabsContent value="members">
                <Members table={table} />
              </TabsContent>
              <TabsContent value="systems">
                <div className="flex flex-col gap-6">
                  {admin && <Systems table={table} />}
                  <section className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold">Fichas da mesa</h3>
                    <TableSheets table={table} />
                  </section>
                </div>
              </TabsContent>
              <TabsContent value="foundry">
                <FoundrySettings table={table} />
              </TabsContent>
              <TabsContent value="session">
                <Session table={table} />
              </TabsContent>
              <TabsContent value="scene">
                <Scene table={table} />
              </TabsContent>
              <TabsContent value="danger">
                <Danger table={table} onDone={close} />
              </TabsContent>
            </div>
          </Tabs>
        </DialogContent>
      )}
    </Dialog>
  )
}

function Members({ table }: { table: TableDetail }) {
  const admin = canAdminTable(table.me)
  const setTag = async (userId: string, nickname: string, tag: TableTag, before: TableTag) => {
    const previous = table.members.find((m) => m.tag === 'mestre')
    const done = await save(tableApi.setMember(table.channelId, userId, { tag }))
    if (done && tag === 'mestre') {
      // One Mestre per mesa: the previous one became a Jogador.
      const who = previous?.userId === table.me?.userId ? 'você' : previous?.nickname
      toast(`${nickname} agora é o Mestre${who ? `; ${who} passou a Jogador` : ''}.`)
    } else if (done) {
      toast(`${nickname} agora é ${TAG_LABEL[tag]}.`, {
        action: {
          label: 'Desfazer',
          onClick: () => void save(tableApi.setMember(table.channelId, userId, { tag: before })),
        },
      })
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted text-xs">
        Tags e Admin valem só nesta mesa. Em outra mesa do mesmo Portal, a mesma pessoa pode ter
        outro papel. Espectadores assistem e escrevem, sem microfone nem câmera. Cada Jogador tem um
        lugar fixo à mesa (bom para transmitir: as câmeras não mudam de lugar).
      </p>
      {canRunTable(table.me) && <MestrePlate table={table} />}
      <ul className="flex flex-col gap-2">
        {table.members.map((m) => (
          <li
            key={m.userId}
            className="border-border flex items-center gap-3 rounded-xl border px-3 py-2"
          >
            <NameAvatar seed={m.userId} name={m.nickname} size="sm" src={m.avatarUrl} />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">
              {m.nickname}
              {m.userId === table.me?.userId && (
                <span className="text-muted font-normal"> (você)</span>
              )}
            </span>
            {admin ? (
              <>
                <div className="w-36">
                  <Select
                    aria-label={`Tag de ${m.nickname}`}
                    value={m.tag}
                    onValueChange={(v) => void setTag(m.userId, m.nickname, v as TableTag, m.tag)}
                    options={(['mestre', 'jogador', 'espectador'] as const).map((t) => ({
                      value: t,
                      label: TAG_LABEL[t],
                    }))}
                  />
                </div>
                {m.tag === 'jogador' && (
                  <div className="w-36">
                    <Select
                      aria-label={`Lugar de ${m.nickname}`}
                      value={m.seat === null ? undefined : String(m.seat)}
                      placeholder="Sem lugar"
                      onValueChange={(v) =>
                        void save(
                          tableApi.setMember(table.channelId, m.userId, { seat: Number(v) }),
                        )
                      }
                      options={Array.from({ length: TABLE_SEATS_MAX }, (_, seat) => {
                        const who = table.members.find(
                          (o) => o.seat === seat && o.userId !== m.userId,
                        )
                        const place = seatPlace(seat)
                        return {
                          value: String(seat),
                          label: `Lugar ${seat + 1} · ${place.side === 'left' ? 'esq.' : 'dir.'}${
                            who ? ` (troca com ${who.nickname})` : ''
                          }`,
                        }
                      })}
                    />
                  </div>
                )}
                <label className="text-muted flex items-center gap-1.5 text-xs">
                  Admin
                  <Switch
                    checked={m.admin}
                    onCheckedChange={(checked) =>
                      void save(tableApi.setMember(table.channelId, m.userId, { admin: checked }))
                    }
                    aria-label={`Admin para ${m.nickname}`}
                  />
                </label>
                {m.userId !== table.me?.userId && (
                  <button
                    type="button"
                    aria-label={`Tirar ${m.nickname} da mesa`}
                    onClick={() =>
                      void tableApi
                        .removeMember(table.channelId, m.userId)
                        .then(() => useTables.getState().load(table.channelId))
                        .catch((e: unknown) =>
                          toast.error(e instanceof Error ? e.message : 'Não deu certo.'),
                        )
                    }
                    className="text-muted hover:text-danger rounded p-1"
                  >
                    <UserX className="size-4" />
                  </button>
                )}
              </>
            ) : (
              <span className="text-muted text-xs">
                {TAG_LABEL[m.tag]}
                {m.admin && ' · Admin'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The plate under the Mestre's portrait at the mesa ("Mestre" unless changed). */
function MestrePlate({ table }: { table: TableDetail }) {
  const [label, setLabel] = useState(table.mestreLabel)
  const next = label.trim()
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (next && next !== table.mestreLabel)
          void save(tableApi.update(table.channelId, { mestreLabel: next }))
      }}
    >
      <div className="flex-1">
        <Field label="Placa do Mestre" hint="Aparece sob o retrato do Mestre na mesa.">
          <Input
            value={label}
            maxLength={MESTRE_LABEL_MAX}
            placeholder={DEFAULT_MESTRE_LABEL}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
      </div>
      <Button type="submit" disabled={!next || next === table.mestreLabel}>
        Salvar
      </Button>
    </form>
  )
}

function Systems({ table }: { table: TableDetail }) {
  const [systems, setSystems] = useState<TableSystem[]>(table.systems)
  const toggle = (id: TableSystem) =>
    setSystems((list) => (list.includes(id) ? list.filter((s) => s !== id) : [...list, id]))
  const changed = systems.join() !== table.systems.join()
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted text-xs">
        O primeiro sistema é o principal: define as rolagens rápidas da mesa. Para trazer a ficha
        pronta de um sistema, use Adicionar ficha abaixo.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {TABLE_SYSTEM_IDS.map((id) => {
          const index = systems.indexOf(id)
          return (
            <button
              key={id}
              type="button"
              role="checkbox"
              aria-checked={index >= 0}
              onClick={() => toggle(id)}
              className={cn(
                'border-border flex items-center gap-2 rounded-xl border p-3 text-left text-sm',
                index >= 0 ? 'border-accent bg-accent/10' : 'hover:bg-surface-2',
              )}
            >
              {index >= 0 ? <Check className="text-accent size-4" /> : <span className="size-4" />}
              {TABLE_SYSTEMS[id].name}
              {index === 0 && (
                <span className="text-accent ml-auto text-[10px] font-semibold">PRINCIPAL</span>
              )}
            </button>
          )
        })}
      </div>
      {changed && (
        <Button
          variant="primary"
          className="self-start"
          disabled={!systems.length}
          onClick={() => void save(tableApi.update(table.channelId, { systems }))}
        >
          Salvar sistemas
        </Button>
      )}
    </div>
  )
}

/** "2026-11-28T20:00" in local time, for the datetime input. */
function localInput(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date(Date.now() + 86_400_000)
  if (!iso) d.setHours(20, 0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function Session({ table }: { table: TableDetail }) {
  const next = table.session.next
  const [when, setWhen] = useState(localInput(next?.at ?? null))
  const [note, setNote] = useState(next?.note ?? '')
  const [busy, setBusy] = useState(false)
  const schedule = async () => {
    setBusy(true)
    const at = new Date(when)
    const done = await save(tableApi.schedule(table.channelId, at.toISOString(), note.trim()))
    setBusy(false)
    if (done) toast.success('Sessão marcada. O Portal foi avisado.')
  }
  return (
    <div className="flex flex-col gap-4">
      <Field label="Quando">
        <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
      </Field>
      <Field label="Nota (opcional)" hint="Ex.: Hospital abandonado, tragam fichas novas.">
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
      </Field>
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !when} onClick={() => void schedule()}>
          {busy && <Loader2 className="animate-spin" />} {next ? 'Remarcar' : 'Marcar sessão'}
        </Button>
        {next && (
          <Button variant="ghost" onClick={() => void save(tableApi.unschedule(table.channelId))}>
            <X /> Desmarcar
          </Button>
        )}
      </div>
      <p className="text-muted text-xs">
        Quem responder &quot;Vou&quot; aparece no aviso da mesa. Ao iniciar a sessão, ela conta como
        a sessão {table.session.number + 1}.
      </p>
    </div>
  )
}

function Scene({ table }: { table: TableDetail }) {
  const [caption, setCaption] = useState(table.scene.caption)
  const [busy, setBusy] = useState(false)
  const upload = async (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      toast.error('A imagem precisa ter até 4 MB.')
      return
    }
    setBusy(true)
    await save(tableApi.uploadScene(table.channelId, file))
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="border-border bg-felt flex aspect-video items-center justify-center overflow-hidden rounded-2xl border">
        {table.scene.url ? (
          <img src={table.scene.url} alt="Cena atual" className="h-full w-full object-contain" />
        ) : (
          <span className="text-parchment/60 text-sm">Sem cena</span>
        )}
      </div>
      <div className="flex gap-2">
        <Button asChild disabled={busy}>
          <label className="cursor-pointer">
            {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />} Escolher imagem
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void upload(file)
              }}
            />
          </label>
        </Button>
        {table.scene.url && (
          <Button
            variant="ghost"
            onClick={() => void save(tableApi.update(table.channelId, { sceneUrl: null }))}
          >
            <X /> Tirar cena
          </Button>
        )}
      </div>
      <Field label="Legenda" hint={`${caption.length}/${SCENE_CAPTION_MAX}`}>
        <div className="flex gap-2">
          <Input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            maxLength={SCENE_CAPTION_MAX}
            placeholder="Cripta · goteiras e vento"
          />
          <Button
            disabled={caption === table.scene.caption}
            onClick={() => void save(tableApi.update(table.channelId, { sceneCaption: caption }))}
          >
            Salvar
          </Button>
        </div>
      </Field>
    </div>
  )
}

function Danger({ table, onDone }: { table: TableDetail; onDone: () => void }) {
  const [typed, setTyped] = useState('')
  const remove = async () => {
    try {
      await tableApi.remove(table.channelId)
      if (useCall.getState().target?.channelId === table.channelId) useCall.getState().leave()
      onDone()
      await usePortals.getState().refreshPortal(table.portalId)
      useNav.getState().openPortal(table.portalId, null)
      toast(`A mesa “${table.name}” foi apagada.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para apagar.')
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        Apagar a mesa apaga o chat, as rolagens, os bilhetes e as sessões marcadas. Não dá para
        desfazer.
      </p>
      <Field label={`Digite “${table.name}” para confirmar`}>
        <Input value={typed} onChange={(e) => setTyped(e.target.value)} />
      </Field>
      <Button
        variant="danger"
        className="self-start"
        disabled={typed.trim() !== table.name}
        onClick={() => void remove()}
      >
        <Trash2 /> Apagar a mesa
      </Button>
    </div>
  )
}
