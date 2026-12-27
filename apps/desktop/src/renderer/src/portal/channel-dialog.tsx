import {
  CHANNEL_NAME_MAX,
  CHANNEL_TOPIC_MAX,
  channelNameSchema,
  type ChannelKind,
  type PortalChannel,
  type PortalSummary,
} from '@share/shared/portal'
import { ArrowDown, ArrowUp, Hash, Loader2, Lock, Trash2, Volume2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  Field,
  Input,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { ChannelAccess, type Access } from './channel-access'
import { ChannelPermissions } from './channel-permissions'
import { usePortalUi, type ChannelDialogTab } from './portal-ui'

const close = () => usePortalUi.getState().set({ channelDialog: null })

/**
 * Creates a channel, or edits one: name, topic, order and its permissions
 * (a mesa only has the permissions here). Needs Gerenciar canais.
 */
export function ChannelDialog({ portal }: { portal: PortalSummary }) {
  const dialog = usePortalUi((s) => s.channelDialog)
  const editing = dialog && 'channel' in dialog ? dialog.channel : null
  const isTable = editing?.kind === 'table'
  const tab: ChannelDialogTab = isTable
    ? 'permissions'
    : dialog && 'channel' in dialog
      ? (dialog.tab ?? 'general')
      : 'general'
  // The channel as it is now (permissions included), not as it was when opened.
  const live = editing ? (portal.channels.find((c) => c.id === editing.id) ?? editing) : null
  const title = !editing
    ? 'Criar canal'
    : isTable
      ? `Permissões da mesa ${editing.name}`
      : `Editar canal #${editing.name}`
  return (
    <Dialog open={!!dialog} onOpenChange={(o) => !o && close()}>
      {dialog && (
        <DialogContent
          title={title}
          className={cn(
            tab === 'permissions'
              ? 'w-[min(760px,calc(100vw-2rem))]'
              : 'w-[min(480px,calc(100vw-2rem))]',
          )}
        >
          {live && !isTable && (
            <Tabs
              value={tab}
              onValueChange={(v) =>
                usePortalUi
                  .getState()
                  .set({ channelDialog: { channel: live, tab: v as ChannelDialogTab } })
              }
              className="px-6 pb-4"
            >
              <TabsList>
                <TabsTrigger value="general">Visão geral</TabsTrigger>
                <TabsTrigger value="permissions">Permissões</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {live && tab === 'permissions' ? (
            <ChannelPermissions key={live.id} portal={portal} channel={live} onDone={close} />
          ) : (
            <ChannelForm
              key={editing?.id ?? 'new'}
              portal={portal}
              editing={live}
              initialKind={
                'kind' in dialog ? dialog.kind : editing?.kind === 'voice' ? 'voice' : 'text'
              }
              onDone={close}
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  )
}

function ChannelForm({
  portal,
  editing,
  initialKind,
  onDone,
}: {
  portal: PortalSummary
  editing: PortalChannel | null
  initialKind: ChannelKind
  onDone: () => void
}) {
  const [kind, setKind] = useState<ChannelKind>(initialKind)
  const [name, setName] = useState(editing?.name ?? '')
  const [topic, setTopic] = useState(editing?.topic ?? '')
  const [isPrivate, setPrivate] = useState(false)
  const [access, setAccess] = useState<Access>({ classIds: [], userIds: [] })
  const [busy, setBusy] = useState(false)
  const parsed = channelNameSchema.safeParse(name)
  const error = name && !parsed.success ? parsed.error.issues[0]?.message : null

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      await usePortals.getState().refreshPortal(portal.id)
      if (done) toast.success(done)
      onDone()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não deu certo. Tente de novo.')
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!parsed.success) return
    if (editing) {
      void run(() => portalApi.updateChannel(editing.id, { name: parsed.data, topic }))
    } else {
      void run(async () => {
        const channel = await portalApi.createChannel(portal.id, {
          kind,
          name: parsed.data,
          topic,
          ...(isPrivate && { private: true, ...access }),
        })
        await usePortals.getState().refreshPortal(portal.id)
        useNav.getState().openPortal(portal.id, channel.id)
      })
    }
  }

  const move = (delta: -1 | 1) => {
    if (!editing) return
    const ids = portal.channels.map((c) => c.id)
    const i = ids.indexOf(editing.id)
    const j = i + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
    void run(() => portalApi.orderChannels(portal.id, ids))
  }

  const remove = () => {
    if (!editing) return
    const what = editing.kind === 'text' ? 'as mensagens e os arquivos dele' : 'o canal de voz'
    if (!window.confirm(`Apagar “${editing.name}”? Isso apaga ${what} para todos.`)) return
    void run(() => portalApi.removeChannel(editing.id), 'Canal apagado.')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 overflow-y-auto px-6 pb-6">
      {!editing && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de canal">
          {(['text', 'voice'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'border-border flex items-center gap-2 rounded-xl border p-3 text-left text-sm transition-colors',
                kind === k ? 'border-accent bg-accent/10' : 'hover:bg-surface-2',
              )}
            >
              {k === 'text' ? <Hash className="size-4" /> : <Volume2 className="size-4" />}
              <span>
                <span className="block font-medium">{k === 'text' ? 'Texto' : 'Voz'}</span>
                <span className="text-muted block text-xs">
                  {k === 'text' ? 'Mensagens, GIFs e arquivos' : 'Voz, vídeo e tela'}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      <Field
        label="Nome"
        hint={
          <span className={cn(error && 'text-danger')}>
            {error ?? `${Array.from(name).length}/${CHANNEL_NAME_MAX}`}
          </span>
        }
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={kind === 'text' ? 'geral' : 'Saguão'}
          autoFocus
        />
      </Field>
      <Field label="Tópico (opcional)" hint={`${Array.from(topic).length}/${CHANNEL_TOPIC_MAX}`}>
        <Input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="Do que se fala aqui"
          maxLength={CHANNEL_TOPIC_MAX + 10}
        />
      </Field>
      {!editing && (
        <div className="border-border bg-surface-2/50 flex items-center gap-3 rounded-xl border p-3">
          <Lock className="text-muted size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Canal privado</p>
            <p className="text-muted text-xs">
              Só quem você escolher (e os administradores) vai ver o canal.
            </p>
          </div>
          <Switch checked={isPrivate} aria-label="Canal privado" onCheckedChange={setPrivate} />
        </div>
      )}
      {!editing && isPrivate && (
        <ChannelAccess portal={portal} value={access} onChange={setAccess} />
      )}
      <div className="flex items-center gap-2 pt-1">
        {editing && (
          <>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Mover para cima"
              onClick={() => move(-1)}
              disabled={busy}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Mover para baixo"
              onClick={() => move(1)}
              disabled={busy}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-danger"
              onClick={remove}
              disabled={busy}
            >
              <Trash2 /> Apagar
            </Button>
          </>
        )}
        <Button
          type="submit"
          variant="primary"
          className="ml-auto"
          disabled={!parsed.success || busy}
        >
          {busy && <Loader2 className="animate-spin" />} {editing ? 'Salvar' : 'Criar canal'}
        </Button>
      </div>
    </form>
  )
}
