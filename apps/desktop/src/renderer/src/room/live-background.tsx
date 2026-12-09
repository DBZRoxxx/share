import { LIVE_BG_MAX_BYTES, LIVE_BG_MAX_SIDE } from '@share/shared/live-layout'
import { ImageIcon, Loader2, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/primitives'
import { portalApi } from '@/lib/portal-api'
import { cn } from '@/lib/utils'
import { toWebp } from '@/lib/webp'
import { useLiveLayout } from '@/stores/live-layout'

const ACCEPT = 'image/png,image/jpeg,image/webp'

/**
 * In the stage's toolbar while Modo Live is on: the wallpaper behind the
 * tiles in this channel. The image goes as WebP, at most LIVE_BG_MAX_SIDE
 * on its longest side, and covers the 16:9 stage. Only the user sees it.
 */
export function LiveBackgroundButton({ channelId }: { channelId: string }) {
  const background = useLiveLayout((s) => s.byChannel[channelId]?.background ?? null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const label = 'Papel de parede do Modo Live'

  const upload = async (file: File) => {
    setBusy(true)
    try {
      const { blob } = await toWebp(file, LIVE_BG_MAX_SIDE, 0.85)
      if (blob.size > LIVE_BG_MAX_BYTES) {
        throw new Error(`A imagem passa de ${LIVE_BG_MAX_BYTES / 1024 / 1024} MB mesmo reduzida.`)
      }
      const res = await portalApi.uploadLiveBackground(channelId, blob)
      useLiveLayout.getState().setBackground(channelId, res.background)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para enviar o papel de parede.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await portalApi.removeLiveBackground(channelId)
      useLiveLayout.getState().setBackground(channelId, null)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para tirar o papel de parede.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover>
      <Tooltip content={label} side="bottom">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className={cn(
              'data-[state=open]:bg-surface-3 data-[state=open]:text-fg relative flex size-8 items-center justify-center rounded-lg transition-colors [&_svg]:size-4',
              background ? 'text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {busy ? <Loader2 className="animate-spin" /> : <ImageIcon />}
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent align="end" className="flex w-72 flex-col gap-3 p-3">
        <div>
          <p className="text-sm font-semibold">Papel de parede</p>
          <p className="text-muted text-xs">Fica atrás das câmeras, só na sua tela.</p>
        </div>
        <div
          className="border-border bg-surface-2 text-muted flex aspect-video items-center justify-center overflow-hidden rounded-lg border bg-cover bg-center text-xs"
          style={background ? { backgroundImage: `url("${encodeURI(background)}")` } : undefined}
        >
          {!background && 'Sem papel de parede'}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void upload(file)
          }}
        />
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="primary"
            className="flex-1"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Upload />}
            {background ? 'Trocar imagem' : 'Escolher imagem'}
          </Button>
          {background && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>
              <Trash2 />
              Remover
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
