import { has, P } from '@share/shared/permissions'
import { isVttVideo, type VttAsset, type VttAssetKind, type VttScene } from '@share/shared/vtt'
import { Castle, Film, Loader2, MapPlus, Search, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { vttApi } from '@/lib/vtt-api'
import { cn } from '@/lib/utils'
import { usePortals } from '@/stores/portals'
import { useVtt } from '@/stores/vtt'
import { useVttAssets } from '@/stores/vtt-assets'
import { forgetTexture, urlOf } from './textures'
import { importDungeonAlchemist, pairFiles } from './import-da'
import { uploadAsset } from './upload'

/** Drag data of a token being dragged from the library onto the map. */
export const ASSET_DRAG_TYPE = 'application/x-share-vtt-asset'

/**
 * The Portal's maps and tokens (the Mestre): send new ones, start a scene
 * from a map or put it under the current scene, drag tokens onto the map.
 */
export function Library({
  portalId,
  channelId,
  scene,
  assets,
  onClose,
}: {
  portalId: string
  channelId: string
  scene: VttScene | null
  assets: VttAsset[] | null
  onClose: () => void
}) {
  const [kind, setKind] = useState<VttAssetKind>(scene ? 'token' : 'map')
  const [query, setQuery] = useState('')
  const [uploads, setUploads] = useState<{ name: string; percent: number }[]>([])
  const input = useRef<HTMLInputElement>(null)
  const daInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState<string | null>(null)
  // Someone may have sent or deleted files since the mesa was opened.
  useEffect(() => {
    void useVttAssets.getState().load(portalId)
  }, [portalId])
  const canUpload = usePortals((s) =>
    has(s.portals.find((p) => p.id === portalId)?.permissions ?? 0, P.UPLOAD_ASSETS),
  )

  /** Dungeon Alchemist exports: each JSON with its map becomes a scene. */
  const importDa = async (files: File[]) => {
    const { pairs, missing } = pairFiles(files)
    if (missing.length) {
      toast.error(`Falta o mapa (imagem ou vídeo com o mesmo nome) de: ${missing.join(', ')}`)
    }
    let last: string | null = null
    for (const pair of pairs) {
      try {
        const scene = await importDungeonAlchemist(portalId, channelId, pair, (step) =>
          setImporting(`${pair.json.name.replace(/\.json$/i, '')}: ${step}`),
        )
        last = scene.id
        toast(`${scene.name} importada com paredes, portas e luzes.`)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : `${pair.json.name} não foi importado.`)
      }
    }
    setImporting(null)
    void useVttAssets.getState().load(portalId)
    await useVtt.getState().loadScenes(channelId)
    if (last) useVtt.getState().viewScene(channelId, last)
  }

  const shown = (assets ?? []).filter(
    (a) => a.kind === kind && a.name.toLowerCase().includes(query.trim().toLowerCase()),
  )

  const send = async (files: File[]) => {
    for (const file of files) {
      setUploads((u) => [...u, { name: file.name, percent: 0 }])
      try {
        const asset = await uploadAsset(portalId, kind, file, (percent) =>
          setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, percent } : x))),
        )
        useVttAssets.getState().add(asset)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : `${file.name} não foi enviado.`)
      } finally {
        setUploads((u) => u.filter((x) => x.name !== file.name))
      }
    }
  }

  const newScene = async (asset: VttAsset) => {
    try {
      const created = await vttApi.createScene(channelId, {
        name: asset.name.slice(0, 60),
        mapAssetId: asset.id,
      })
      await useVtt.getState().loadScenes(channelId)
      useVtt.getState().viewScene(channelId, created.id)
      toast(
        created.active
          ? `${created.name} está na mesa.`
          : `${created.name} criada. Ative em Cenas quando quiser mostrar aos jogadores.`,
      )
      setKind('token')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para criar a cena.')
    }
  }

  const setAsMap = async (asset: VttAsset) => {
    if (!scene) return
    try {
      const updated = await vttApi.updateScene(channelId, scene.id, {
        mapAssetId: asset.id,
        width: asset.width,
        height: asset.height,
      })
      useVtt.getState().setSceneLocal(updated)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para trocar o mapa.')
    }
  }

  const remove = async (asset: VttAsset) => {
    if (!window.confirm(`Apagar “${asset.name}” da biblioteca do Portal?`)) return
    try {
      await vttApi.deleteAsset(portalId, asset.id)
      useVttAssets.getState().remove(portalId, asset.id)
      forgetTexture(asset.id)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para apagar.')
    }
  }

  return (
    <aside
      className="border-border bg-surface/95 absolute top-3 right-3 bottom-3 z-20 flex w-80 flex-col rounded-xl border shadow-2xl backdrop-blur"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length || !canUpload) return
        e.preventDefault()
        void send([...e.dataTransfer.files])
      }}
    >
      <header className="flex items-center gap-2 p-3 pb-2">
        <h3 className="font-display flex-1 text-sm font-bold">Biblioteca do Portal</h3>
        <button
          type="button"
          aria-label="Fechar a biblioteca"
          onClick={onClose}
          className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="flex gap-1 px-3">
        <div className="bg-surface-2 flex flex-1 rounded-lg p-0.5 text-xs">
          {(
            [
              ['map', 'Mapas'],
              ['token', 'Tokens'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setKind(value)}
              className={cn(
                'flex-1 rounded-md py-1 font-medium',
                kind === value ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {canUpload && (
          <Button size="sm" onClick={() => input.current?.click()}>
            <Upload /> Enviar
          </Button>
        )}
        <input
          ref={input}
          type="file"
          multiple
          accept={
            kind === 'map'
              ? 'image/webp,image/png,image/jpeg,image/gif,video/webm,video/mp4'
              : 'image/webp,image/png,image/jpeg,image/gif'
          }
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) void send(files)
          }}
        />
      </div>
      {kind === 'map' && canUpload && (
        <div className="mx-3 mt-2">
          <Button
            size="sm"
            variant="secondary"
            className="w-full"
            disabled={!!importing}
            onClick={() => daInput.current?.click()}
            title="Escolha o .json e a imagem ou vídeo do mapa (pode escolher vários mapas de uma vez)"
          >
            {importing ? <Loader2 className="animate-spin" /> : <Castle />} Importar do Dungeon
            Alchemist
          </Button>
          {importing && <p className="text-muted mt-1 truncate text-[11px]">{importing}</p>}
          <input
            ref={daInput}
            type="file"
            multiple
            accept=".json,application/json,image/webp,image/png,image/jpeg,video/webm,video/mp4"
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) void importDa(files)
            }}
          />
        </div>
      )}
      <label className="border-border bg-surface-2 mx-3 mt-2 flex items-center gap-2 rounded-lg border px-2 text-sm">
        <Search className="text-muted size-3.5" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={kind === 'map' ? 'Buscar mapas' : 'Buscar tokens'}
          className="h-8 min-w-0 flex-1 bg-transparent outline-none"
        />
      </label>
      {uploads.map((u) => (
        <div key={u.name} className="mx-3 mt-2 text-xs">
          <div className="flex justify-between">
            <span className="truncate">{u.name}</span>
            <span className="text-muted">{Math.round(u.percent)}%</span>
          </div>
          <div className="bg-surface-3 mt-1 h-1 overflow-hidden rounded-full">
            <div className="bg-accent h-full" style={{ width: `${u.percent}%` }} />
          </div>
        </div>
      ))}
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!assets ? (
          <div className="flex justify-center p-6">
            <Loader2 className="text-muted size-5 animate-spin" />
          </div>
        ) : !shown.length ? (
          <p className="text-muted p-4 text-center text-xs">
            {kind === 'map'
              ? 'Envie um mapa (imagem ou vídeo) ou arraste os arquivos para cá.'
              : 'Envie imagens de tokens ou arraste os arquivos para cá. Depois, arraste o token para o mapa.'}
          </p>
        ) : (
          <ul className={cn('grid gap-2', kind === 'map' ? 'grid-cols-1' : 'grid-cols-3')}>
            {shown.map((asset) => (
              <li key={asset.id} className="group relative">
                <div
                  draggable={kind === 'token' && !!scene}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(ASSET_DRAG_TYPE, asset.id)
                    e.dataTransfer.effectAllowed = 'copy'
                  }}
                  title={kind === 'token' ? 'Arraste para o mapa' : asset.name}
                  className={cn(
                    'border-border overflow-hidden rounded-lg border bg-black/40',
                    kind === 'token' ? 'aspect-square cursor-grab' : 'aspect-video',
                  )}
                >
                  <Thumb portalId={portalId} asset={asset} />
                </div>
                <p className="mt-1 truncate text-[11px]">{asset.name}</p>
                {kind === 'map' && (
                  <div className="mt-1 flex gap-1">
                    <Button size="sm" variant="secondary" onClick={() => void newScene(asset)}>
                      <MapPlus /> Nova cena
                    </Button>
                    {scene && scene.mapAssetId !== asset.id && (
                      <Button size="sm" variant="ghost" onClick={() => void setAsMap(asset)}>
                        Usar nesta cena
                      </Button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  aria-label={`Apagar ${asset.name}`}
                  onClick={() => void remove(asset)}
                  className="bg-bg/80 text-muted hover:text-danger absolute top-1 right-1 hidden rounded-md p-1 group-hover:block"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

/** A small view of an asset (a video shows its first frame). */
function Thumb({ portalId, asset }: { portalId: string; asset: VttAsset }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void urlOf(portalId, asset.id).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [portalId, asset.id])
  if (!url) return <div className="h-full w-full animate-pulse bg-white/5" />
  if (isVttVideo(asset.contentType)) {
    return (
      <div className="relative h-full w-full">
        <video src={url} muted preload="metadata" className="h-full w-full object-cover" />
        <Film className="absolute right-1 bottom-1 size-3.5 text-white drop-shadow" />
      </div>
    )
  }
  return (
    <img
      src={url}
      alt={asset.name}
      draggable={false}
      className={cn('h-full w-full', asset.kind === 'token' ? 'object-contain' : 'object-cover')}
    />
  )
}
