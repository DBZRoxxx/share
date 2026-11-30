import {
  gridSchema,
  type VttAsset,
  type VttGrid,
  type VttScene,
  type VttSceneSettings,
} from '@share/shared/vtt'
import { Check, Eye, MapIcon, Plus, Radio, Settings, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/primitives'
import { vttApi } from '@/lib/vtt-api'
import { cn } from '@/lib/utils'
import { useVtt } from '@/stores/vtt'
import { SceneLighting, setSceneSettings } from './scene-lighting'

/**
 * The mesa's scenes (the Mestre): which one everybody sees, which one is on
 * the Mestre's screen (to prepare it). A right click (or the gear) opens a
 * scene's settings: map and grid, light and sight.
 */
export function ScenesPanel({
  channelId,
  scenes,
  viewing,
  assets,
  onClose,
}: {
  channelId: string
  scenes: VttScene[]
  viewing: string | null
  assets: VttAsset[]
  onClose: () => void
}) {
  const [configuring, setConfiguring] = useState<string | null>(null)
  const configured = scenes.find((s) => s.id === configuring) ?? null

  const run = async (fn: () => Promise<unknown>, fail: string) => {
    try {
      await fn()
      await useVtt.getState().loadScenes(channelId)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : fail)
    }
  }

  const create = () =>
    run(async () => {
      const scene = await vttApi.createScene(channelId, { name: `Cena ${scenes.length + 1}` })
      useVtt.getState().viewScene(channelId, scene.id)
    }, 'Não deu para criar a cena.')

  const activate = (scene: VttScene) =>
    void run(async () => {
      await vttApi.updateScene(channelId, scene.id, { active: true })
      useVtt.getState().viewScene(channelId, scene.id)
    }, 'Não deu para ativar a cena.')

  const remove = (scene: VttScene) => {
    if (!window.confirm(`Apagar “${scene.name}” e tudo o que está nela?`)) return
    void run(() => vttApi.deleteScene(channelId, scene.id), 'Não deu para apagar.')
  }

  return (
    <aside className="border-border bg-surface/95 absolute top-3 right-3 bottom-3 z-20 flex w-80 flex-col rounded-xl border shadow-2xl backdrop-blur">
      <header className="flex items-center gap-2 p-3 pb-2">
        <h3 className="font-display flex-1 text-sm font-bold">Cenas</h3>
        <Button size="sm" variant="ghost" onClick={() => void create()}>
          <Plus /> Cena vazia
        </Button>
        <button
          type="button"
          aria-label="Fechar as cenas"
          onClick={onClose}
          className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1"
        >
          <X className="size-4" />
        </button>
      </header>
      <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3">
        {scenes.map((scene) => {
          const map = assets.find((a) => a.id === scene.mapAssetId)
          return (
            <ContextMenu key={scene.id}>
              <ContextMenuTrigger asChild>
                <li
                  className={cn(
                    'flex items-center gap-1.5 rounded-lg border p-2',
                    scene.id === viewing ? 'border-accent bg-accent/10' : 'border-border',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => useVtt.getState().viewScene(channelId, scene.id)}
                    className="min-w-0 flex-1 text-left"
                    title="Abrir na sua tela (botão direito: mais opções)"
                  >
                    <span className="block truncate text-sm font-semibold">{scene.name}</span>
                    <span className="text-muted block truncate text-[11px]">
                      {map ? map.name : 'Sem mapa'} · {scene.width} × {scene.height}
                    </span>
                  </button>
                  {scene.active ? (
                    <span className="bg-success/15 text-success flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold">
                      <Radio className="size-3" /> Na mesa
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      title="Mostrar esta cena a todos"
                      onClick={() => activate(scene)}
                    >
                      <Eye /> Ativar
                    </Button>
                  )}
                  <button
                    type="button"
                    aria-label={`Configurações de ${scene.name}`}
                    title="Configurações"
                    onClick={() => setConfiguring(scene.id)}
                    className="text-muted hover:text-fg rounded p-1"
                  >
                    <Settings className="size-3.5" />
                  </button>
                </li>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuLabel>{scene.name}</ContextMenuLabel>
                <ContextMenuItem onSelect={() => useVtt.getState().viewScene(channelId, scene.id)}>
                  <MapIcon /> Abrir na minha tela
                </ContextMenuItem>
                {!scene.active && (
                  <ContextMenuItem onSelect={() => activate(scene)}>
                    <Eye /> Ativar para todos
                  </ContextMenuItem>
                )}
                <ContextMenuItem onSelect={() => setConfiguring(scene.id)}>
                  <Settings /> Configurações
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem
                  className="text-danger [&_svg]:text-danger"
                  onSelect={() => remove(scene)}
                >
                  <Trash2 /> Apagar
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
      </ul>
      <Dialog open={!!configured} onOpenChange={(open) => !open && setConfiguring(null)}>
        {configured && (
          <DialogContent
            title={`Configurações: ${configured.name}`}
            className="w-[min(440px,calc(100vw-2rem))]"
          >
            <Tabs defaultValue="grid" className="flex min-h-0 flex-1 flex-col">
              <TabsList className="mx-6 mb-3 self-start">
                <TabsTrigger value="grid">Mapa e grade</TabsTrigger>
                <TabsTrigger value="light">Luz e visão</TabsTrigger>
              </TabsList>
              <TabsContent
                forceMount
                value="grid"
                className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
              >
                <GridSettings key={configured.id} channelId={channelId} scene={configured} />
              </TabsContent>
              <TabsContent
                forceMount
                value="light"
                className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
              >
                <LightSettings channelId={channelId} scene={configured} />
              </TabsContent>
            </Tabs>
          </DialogContent>
        )}
      </Dialog>
    </aside>
  )
}

const panelBody = 'flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-6 pb-6 text-xs'

/** Name and grid of the scene on screen (saved with "Salvar"). */
function GridSettings({ channelId, scene }: { channelId: string; scene: VttScene }) {
  const [name, setName] = useState(scene.name)
  const [grid, setGrid] = useState<VttGrid>(scene.grid)
  const [busy, setBusy] = useState(false)
  const dirty = name.trim() !== scene.name || JSON.stringify(grid) !== JSON.stringify(scene.grid)

  const save = async () => {
    const parsed = gridSchema.safeParse(grid)
    if (!parsed.success || !name.trim()) {
      toast.error('Confira o nome e a grade.')
      return
    }
    setBusy(true)
    try {
      const updated = await vttApi.updateScene(channelId, scene.id, {
        name: name.trim(),
        grid: parsed.data,
      })
      useVtt.getState().setSceneLocal(updated)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para salvar.')
    } finally {
      setBusy(false)
    }
  }

  const num = (v: string) => (v.trim() === '' ? 0 : Number(v.replace(',', '.')))
  const field =
    'border-border bg-surface-2 h-8 w-full min-w-0 rounded-md border px-2 text-sm outline-none focus:border-accent'

  return (
    <section className={panelBody}>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Nome</span>
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          className={field}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-muted">Grade</span>
          <select
            value={grid.type}
            onChange={(e) => setGrid({ ...grid, type: e.target.value as VttGrid['type'] })}
            className={field}
          >
            <option value="square">Quadrada</option>
            <option value="none">Sem grade</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Casa (px do mapa)</span>
          <input
            inputMode="numeric"
            value={grid.size}
            onChange={(e) => setGrid({ ...grid, size: num(e.target.value) })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Cada casa mede</span>
          <input
            inputMode="decimal"
            value={grid.distance}
            onChange={(e) => setGrid({ ...grid, distance: num(e.target.value) })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Unidade</span>
          <input
            value={grid.units}
            maxLength={8}
            onChange={(e) => setGrid({ ...grid, units: e.target.value })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Deslocar X</span>
          <input
            inputMode="numeric"
            value={grid.offsetX}
            onChange={(e) => setGrid({ ...grid, offsetX: num(e.target.value) })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Deslocar Y</span>
          <input
            inputMode="numeric"
            value={grid.offsetY}
            onChange={(e) => setGrid({ ...grid, offsetY: num(e.target.value) })}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Cor da grade</span>
          <input
            type="color"
            value={grid.color}
            onChange={(e) => setGrid({ ...grid, color: e.target.value })}
            className="h-8 w-full cursor-pointer rounded-md bg-transparent"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Opacidade</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={grid.alpha}
            onChange={(e) => setGrid({ ...grid, alpha: Number(e.target.value) })}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Diagonais na régua</span>
        <select
          value={grid.diagonals}
          onChange={(e) => setGrid({ ...grid, diagonals: e.target.value as VttGrid['diagonals'] })}
          className={field}
        >
          <option value="equal">Contam como uma casa</option>
          <option value="alternate">1, 2, 1, 2… (regra 5/10)</option>
          <option value="euclidean">Distância real</option>
        </select>
      </label>
      <div className="mt-auto pt-2">
        <Button
          size="sm"
          variant="primary"
          className="w-full"
          disabled={!dirty || busy}
          onClick={() => void save()}
        >
          <Check /> Salvar cena
        </Button>
      </div>
    </section>
  )
}

/** Light and sight of the scene on screen: they apply at once. */
function LightSettings({ channelId, scene }: { channelId: string; scene: VttScene }) {
  const { settings } = scene
  const set = (patch: Partial<VttSceneSettings>) => setSceneSettings(scene, patch)
  return (
    <section className={panelBody}>
      <SceneLighting scene={scene} />
      <div className="border-border my-1 border-t" />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={settings.tokenVision}
          onChange={(e) => set({ tokenVision: e.target.checked })}
          className="accent-accent"
        />
        Visão dos tokens (jogadores veem só o que seus tokens veem)
      </label>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={settings.fog}
          disabled={!settings.tokenVision}
          onChange={(e) => set({ fog: e.target.checked })}
          className="accent-accent"
        />
        Névoa explorada (o que já foi visto fica esmaecido)
      </label>
      {settings.tokenVision && settings.fog && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            if (!window.confirm('Cobrir a cena de névoa de novo para todos os jogadores?')) return
            vttApi
              .resetFog(channelId, scene.id)
              .then(() => toast('A névoa voltou para todos.'))
              .catch((e: unknown) =>
                toast.error(e instanceof Error ? e.message : 'Não deu para limpar a névoa.'),
              )
          }}
        >
          Cobrir a cena de novo
        </Button>
      )}
      <p className="text-muted mt-auto pt-2">Estas opções valem na hora, para todos.</p>
    </section>
  )
}
