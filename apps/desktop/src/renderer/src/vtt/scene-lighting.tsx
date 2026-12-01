import type { VttScene, VttSceneSettings } from '@share/shared/vtt'
import { toast } from 'sonner'
import { vttApi } from '@/lib/vtt-api'
import { cn } from '@/lib/utils'
import { useVtt } from '@/stores/vtt'

/**
 * A scene's light settings change at once on the Mestre's screen and reach
 * the server a moment later (once a slider stops moving), like Foundry's
 * darkness level.
 */

const timers = new Map<string, ReturnType<typeof setTimeout>>()
/** Changes not sent yet, per scene (kept even if the scene is fetched again meanwhile). */
const unsent = new Map<string, Partial<VttSceneSettings>>()
/** Saves started per scene: only the last one's answer is kept. */
const saving = new Map<string, number>()

function sceneOf(channelId: string, sceneId: string): VttScene | undefined {
  return useVtt.getState().tables[channelId]?.scenes?.find((s) => s.id === sceneId)
}

export function setSceneSettings(scene: VttScene, patch: Partial<VttSceneSettings>) {
  const now = sceneOf(scene.channelId, scene.id) ?? scene
  useVtt.getState().setSceneLocal({ ...now, settings: { ...now.settings, ...patch } })
  unsent.set(scene.id, { ...unsent.get(scene.id), ...patch })
  clearTimeout(timers.get(scene.id))
  timers.set(
    scene.id,
    setTimeout(() => {
      timers.delete(scene.id)
      const latest = sceneOf(scene.channelId, scene.id)
      const changes = unsent.get(scene.id)
      unsent.delete(scene.id)
      if (!latest) return
      const settings = { ...latest.settings, ...changes }
      const n = (saving.get(scene.id) ?? 0) + 1
      saving.set(scene.id, n)
      vttApi
        .updateScene(scene.channelId, scene.id, { settings })
        .then((updated) => {
          // A newer change in the meantime wins over this answer.
          if (saving.get(scene.id) === n && !timers.has(scene.id)) {
            useVtt.getState().setSceneLocal(updated)
          }
        })
        .catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : 'Não deu para salvar a cena.')
          void useVtt.getState().loadScenes(scene.channelId)
        })
    }, 300),
  )
}

/** Darkness level and global illumination of a scene, applied as they change. */
export function SceneLighting({ scene, dark = false }: { scene: VttScene; dark?: boolean }) {
  const s = scene.settings
  const set = (patch: Partial<VttSceneSettings>) => setSceneSettings(scene, patch)
  const muted = dark ? 'text-white/60' : 'text-muted'
  const threshold = s.globalLightThreshold
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1">
        <span className="flex items-center justify-between">
          <span className="font-semibold">Nível de escuridão</span>
          <span className="tabular-nums">{Math.round(s.darkness * 100)}%</span>
        </span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={s.darkness}
          onChange={(e) => set({ darkness: Number(e.target.value) })}
        />
        <span className={muted}>
          Escurece a cena, como a noite ou um lugar mal iluminado. As luzes clareiam o que alcançam.
        </span>
      </label>
      <div className="flex gap-1">
        {(
          [
            ['Dia', 0],
            ['Entardecer', 0.5],
            ['Noite', 0.85],
            ['Breu', 1],
          ] as const
        ).map(([label, value]) => (
          <button
            key={label}
            type="button"
            onClick={() => set({ darkness: value })}
            className={cn(
              'flex-1 rounded-md px-1 py-1',
              s.darkness === value
                ? 'bg-accent text-accent-fg'
                : dark
                  ? 'hover:bg-white/15'
                  : 'hover:bg-surface-3',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={s.globalLight}
          onChange={(e) => set({ globalLight: e.target.checked })}
          className="accent-accent mt-0.5"
        />
        <span>
          Iluminação global
          <span className={cn('block', muted)}>
            Os tokens enxergam tudo na linha de visão, mesmo fora das luzes. Desligada, só veem onde
            há luz ou com visão no escuro.
          </span>
        </span>
      </label>
      {s.globalLight && (
        <label className="flex flex-col gap-1">
          <span className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={threshold !== null}
              onChange={(e) => set({ globalLightThreshold: e.target.checked ? 0.5 : null })}
              className="accent-accent"
            />
            <span className="flex-1">Só até certa escuridão</span>
            {threshold !== null && (
              <span className="tabular-nums">{Math.round(threshold * 100)}%</span>
            )}
          </span>
          {threshold !== null && (
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={threshold}
              onChange={(e) => set({ globalLightThreshold: Number(e.target.value) })}
            />
          )}
        </label>
      )}
    </div>
  )
}
