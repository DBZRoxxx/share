import { RoomContext, useRoomContext } from '@livekit/components-react'
import type { MainSettings } from '@shared/ipc'
import {
  Bell,
  Mic,
  Play,
  RefreshCw,
  Settings2,
  UserRound,
  Video,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ConnectedAccounts, ProfileEditor } from '@/components/profile-editor'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  Select,
  Slider,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { useDevices } from '@/lib/devices'
import { CODEC_LABELS } from '@/lib/media'
import { previewSound } from '@/lib/sounds'
import { cn, versionLabel } from '@/lib/utils'
import { usePrefs, type PreferredCodec } from '@/stores/prefs'
import { useSettingsUi, type SettingsTab } from '@/stores/settings-ui'
import { AudioSection, ToggleRow } from './audio-settings'
import { checkForUpdates, useUpdate } from '@/stores/update'

interface TabDef {
  value: SettingsTab
  label: string
  icon: LucideIcon
  /** Only shown while in a room. */
  roomOnly?: boolean
}

const TABS: TabDef[] = [
  { value: 'profile', label: 'Você', icon: UserRound },
  { value: 'audio', label: 'Voz e áudio', icon: Mic },
  { value: 'video', label: 'Vídeo', icon: Video, roomOnly: true },
  { value: 'notifications', label: 'Notificações', icon: Bell },
  { value: 'app', label: 'App', icon: Settings2 },
]

export function SettingsDialog() {
  const open = useSettingsUi((s) => s.open)
  const setOpen = useSettingsUi((s) => s.setOpen)
  const room = useSettingsUi((s) => s.room)
  const savedTab = useSettingsUi((s) => s.tab)
  const setTab = useSettingsUi((s) => s.setTab)
  const tabs = TABS.filter((t) => room || !t.roomOnly)
  // A room-only tab picked last time falls back to audio outside a room.
  const tab = tabs.some((t) => t.value === savedTab) ? savedTab : 'audio'

  const hint = room ? undefined : 'Valem para todas as salas.'

  // Large, like Discord's: sections in a column at the left, the open one at the right.
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        title="Configurações"
        description={hint}
        hideHeader
        className="h-[min(860px,calc(100vh-4rem))] w-[min(1280px,calc(100vw-4rem))] overflow-hidden"
      >
        {open && (
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as SettingsTab)}
            orientation="vertical"
            className="flex min-h-0 flex-1"
          >
            <aside className="border-border bg-bg/40 flex w-60 shrink-0 flex-col overflow-y-auto border-r p-3 pt-6">
              <p className="text-muted px-2.5 pb-2 text-xs font-semibold tracking-wide uppercase">
                Configurações
              </p>
              <TabsList className="flex flex-col gap-0.5 bg-transparent p-0">
                {tabs.map(({ value, label, icon: Icon }) => (
                  <TabsTrigger
                    key={value}
                    value={value}
                    className="hover:bg-surface-2 flex w-full items-center gap-2.5 px-2.5 py-2 text-left"
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" /> {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {hint && <p className="text-muted mt-auto px-2.5 pt-4 text-xs">{hint}</p>}
            </aside>
            <div className="relative flex min-w-0 flex-1 flex-col">
              <DialogClose
                className="text-muted hover:bg-surface-2 hover:text-fg absolute top-4 right-4 z-10 rounded-lg p-1.5 transition-colors"
                aria-label="Fechar"
              >
                <X className="size-5" />
              </DialogClose>
              <div className="min-h-0 flex-1 overflow-y-auto px-10 pt-10 pb-10">
                <div className="mx-auto max-w-2xl">
                  <h2 className="mb-6 text-xl font-semibold">
                    {tabs.find((t) => t.value === tab)?.label}
                  </h2>
                  <TabsContent value="profile" className="outline-none">
                    <ProfileSection />
                  </TabsContent>
                  {room && (
                    <RoomContext.Provider value={room}>
                      <TabsContent value="video" className="outline-none">
                        <VideoSection />
                      </TabsContent>
                    </RoomContext.Provider>
                  )}
                  <TabsContent value="audio" className="outline-none">
                    <AudioSection room={room} />
                  </TabsContent>
                  <TabsContent value="notifications" className="outline-none">
                    <NotificationsSection />
                  </TabsContent>
                  <TabsContent value="app" className="outline-none">
                    <AppSection />
                  </TabsContent>
                </div>
              </div>
            </div>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** The account: profile, connected Google/Discord accounts and sign out. */
function ProfileSection() {
  return (
    <div className="flex flex-col gap-8">
      <ProfileEditor />
      <div className="border-border border-t pt-6">
        <ConnectedAccounts />
      </div>
    </div>
  )
}

/** Camera and video settings of the room the user is in (the camera switches live). */
function VideoSection() {
  const room = useRoomContext()
  const prefs = usePrefs()
  const cameras = useDevices('videoinput')

  const switchCamera = async (id: string) => {
    prefs.set({ cameraId: id })
    try {
      await room.switchActiveDevice('videoinput', id)
    } catch (error) {
      console.error(error)
      toast.error('Não foi possível trocar a câmera.')
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <Field label="Câmera">
        <Select
          aria-label="Câmera"
          value={prefs.cameraId ?? cameras[0]?.value}
          options={cameras}
          placeholder="Nenhuma câmera encontrada"
          onValueChange={(id) => void switchCamera(id)}
        />
      </Field>
      <Field
        label="Codec de vídeo"
        hint="Vale para o próximo compartilhamento ou câmera que você abrir."
      >
        <Select
          aria-label="Codec de vídeo"
          value={prefs.videoCodec}
          options={(Object.keys(CODEC_LABELS) as PreferredCodec[]).map((c) => ({
            value: c,
            label: CODEC_LABELS[c],
          }))}
          onValueChange={(v) => prefs.set({ videoCodec: v as PreferredCodec })}
        />
      </Field>
      <ToggleRow
        label="Mostrar minha própria tela"
        hint="Exibe sua tela compartilhada no palco junto com as outras."
        checked={prefs.showOwnScreen}
        onChange={(v) => prefs.set({ showOwnScreen: v })}
      />
      <ToggleRow
        label="Mostrar estatísticas nos vídeos"
        hint="Resolução, fps e taxa de bits de cada vídeo."
        checked={prefs.showStats}
        onChange={(v) => prefs.set({ showStats: v })}
      />
    </section>
  )
}

/** Per user: applies to every room, now and later. */
function NotificationsSection() {
  const n = usePrefs((s) => s.notifications)
  const setN = usePrefs((s) => s.setNotifications)
  return (
    <section className="flex flex-col gap-3">
      <ToggleRow
        label="Mensagens novas"
        hint="Avisa cada mensagem nos canais e no chat da voz."
        checked={n.messages}
        onChange={(v) => setN({ messages: v })}
      />
      <ToggleRow
        label="Respostas às suas mensagens"
        hint="Aviso e som próprios quando alguém responde você."
        checked={n.replies}
        onChange={(v) => setN({ replies: v })}
      />
      <ToggleRow
        label="Reações às suas mensagens"
        hint="Quando alguém reage a uma mensagem sua. Reações entre outras pessoas não avisam."
        checked={n.reactions}
        onChange={(v) => setN({ reactions: v })}
      />
      <ToggleRow
        label="Entrada e saída de pessoas"
        hint="Som (e aviso) quando alguém entra ou sai da voz."
        checked={n.joinLeave}
        onChange={(v) => setN({ joinLeave: v })}
      />
      <ToggleRow
        label="Notificações do Windows"
        hint="Quando o Tavernly está minimizado, na bandeja ou atrás de outras janelas."
        checked={n.desktop}
        onChange={(v) => setN({ desktop: v })}
      />
      <WindowsNotificationTest />
      <ToggleRow
        label="Sons"
        hint="Um som curto para cada notificação."
        checked={n.sounds}
        onChange={(v) => setN({ sounds: v })}
      />
      <div className={cn('flex items-center gap-3', !n.sounds && 'pointer-events-none opacity-50')}>
        <Volume2 className="text-muted size-4 shrink-0" aria-hidden="true" />
        <Slider
          aria-label="Volume das notificações"
          min={0}
          max={1}
          step={0.05}
          value={[n.volume]}
          onValueChange={([v]) => setN({ volume: v ?? 0 })}
          onValueCommit={() => previewSound('message')}
        />
        <Button size="sm" variant="secondary" onClick={() => previewSound('message')}>
          <Play /> Testar som
        </Button>
      </div>
    </section>
  )
}

type TestState =
  { state: 'idle' | 'testing' } | { state: 'shown' } | { state: 'blocked'; message: string }

/**
 * Shows a Windows notification right away, or says why Windows would hide it
 * (notifications off for every app, or for Tavernly).
 */
function WindowsNotificationTest() {
  const [test, setTest] = useState<TestState>({ state: 'idle' })

  const run = async () => {
    setTest({ state: 'testing' })
    const d = await window.share.notifications.diagnose()
    if (!d.supported || d.globalOff || d.appOff) {
      setTest({
        state: 'blocked',
        message: !d.supported
          ? 'Este Windows não aceita notificações de apps.'
          : d.globalOff
            ? 'As notificações estão desligadas no Windows para todos os apps.'
            : 'As notificações do Tavernly estão desligadas nas configurações do Windows.',
      })
      return
    }
    const result = await window.share.notifications.show({
      id: crypto.randomUUID(),
      title: 'Notificações funcionando',
      body: 'É assim que as mensagens chegam quando o Tavernly está em segundo plano.',
    })
    setTest(
      result.ok
        ? { state: 'shown' }
        : { state: 'blocked', message: `O Windows recusou a notificação (${result.error}).` },
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={test.state === 'testing'}
          onClick={() => void run()}
        >
          <Bell /> Testar notificação do Windows
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void window.share.notifications.openSettings()}
        >
          Abrir configurações do Windows
        </Button>
      </div>
      {test.state === 'blocked' && (
        <p className="text-danger text-xs" role="alert">
          {test.message} Ligue em Configurações → Sistema → Notificações.
        </p>
      )}
      {test.state === 'shown' && (
        <p className="text-muted text-xs">
          Não apareceu no canto da tela? O “Não perturbe” do Windows pode estar ligado (ele liga
          sozinho durante jogos e em tela cheia): a notificação fica guardada na central de
          notificações, perto do relógio.
        </p>
      )}
    </div>
  )
}

/** Settings stored by the main process (they apply even before the window loads). */
function AppSection() {
  const [settings, setSettings] = useState<MainSettings | null>(null)
  const [version, setVersion] = useState<string | null>(null)
  const [canOpenAtLogin, setCanOpenAtLogin] = useState(true)
  const checking = useUpdate((u) => u.checking)

  useEffect(() => {
    let alive = true
    void window.share.settings.get().then((s) => alive && setSettings(s))
    void window.share.app.info().then((i) => {
      if (!alive) return
      setVersion(versionLabel(i))
      setCanOpenAtLogin(i.canOpenAtLogin)
    })
    return () => {
      alive = false
    }
  }, [])

  return (
    <section className="flex flex-col gap-3">
      <ToggleRow
        label="Abrir o Tavernly junto com o Windows"
        hint={
          canOpenAtLogin
            ? 'Ele inicia em segundo plano, só com o ícone perto do relógio.'
            : 'Disponível só no app instalado.'
        }
        checked={canOpenAtLogin && (settings?.openAtLogin ?? true)}
        disabled={!canOpenAtLogin}
        onChange={(v) => void window.share.settings.set({ openAtLogin: v }).then(setSettings)}
      />
      <ToggleRow
        label="Ao fechar, continuar rodando na bandeja"
        hint="Fechar a janela não tira você da voz. Para sair de vez, use o ícone do Tavernly perto do relógio."
        checked={settings?.closeToTray ?? true}
        onChange={(v) => void window.share.settings.set({ closeToTray: v }).then(setSettings)}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-muted text-xs">{version ? `Tavernly versão ${version}` : ''}</p>
        <Button
          size="sm"
          variant="secondary"
          disabled={checking}
          onClick={() => void checkForUpdates()}
        >
          <RefreshCw className={checking ? 'animate-spin' : ''} /> Verificar atualizações
        </Button>
      </div>
    </section>
  )
}
