import { parseMusicLink, type QueueItem } from '@share/shared/music'
import { Loader2, Music, Play, Repeat, Shuffle, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input, Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { AddMediaDialog, type PendingMedia } from './add-media-dialog'
import {
  Cover,
  ModeIcon,
  ProgressBar,
  SpotifyIcon,
  TransportButtons,
  VolumeControl,
} from './music-controls'
import { formatTime, listedQueue } from './music-logic'
import { useCurrentItem, useMusic } from './music-store'
import { musicActions } from './use-music'

const NO_ITEMS: QueueItem[] = []

/** "Música" tab of the side panel: add links, see what's playing and the queue. */
export function MusicPanel() {
  const [url, setUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState<PendingMedia | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const queue = useMusic((s) => s.room?.queue ?? NO_ITEMS)
  const index = useMusic((s) => s.room?.index ?? 0)
  const shuffle = useMusic((s) => !!s.room?.shuffle)
  const repeat = useMusic((s) => !!s.room?.repeat)
  const list = useMemo(() => {
    const turns = new Map(queue.map((q, turn) => [q.id, turn]))
    return listedQueue({ queue, shuffle }).map((q) => ({ item: q, turn: turns.get(q.id)! }))
  }, [queue, shuffle])
  const item = useCurrentItem()
  const available = musicActions.available()

  useEffect(() => inputRef.current?.focus(), [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const text = url.trim()
    if (!text || loading) return
    const link = parseMusicLink(text)
    if (!link) {
      toast.error('Cole um link do YouTube ou do Spotify (música, álbum ou playlist).')
      return
    }
    setLoading(true)
    try {
      const res = await musicActions.resolve(text)
      setPending({ res, startS: link.source === 'youtube' ? link.startS : undefined })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível ler esse link.')
    } finally {
      setLoading(false)
    }
  }

  const upcoming = queue.length - Math.min(index + 1, queue.length)

  return (
    <>
      <form onSubmit={(e) => void submit(e)} className="flex gap-2 px-3 pt-1 pb-3">
        <Input
          ref={inputRef}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Link do YouTube ou Spotify"
          aria-label="Link do YouTube ou do Spotify"
          disabled={!available}
          spellCheck={false}
        />
        <Button type="submit" variant="primary" disabled={!available || !url.trim() || loading}>
          {loading ? <Loader2 className="animate-spin" /> : <Play />}
          Tocar
        </Button>
      </form>

      {loading && (
        <p role="status" className="text-muted px-4 pb-3 text-xs">
          Procurando as músicas…
        </p>
      )}

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        {!available ? (
          <p className="text-muted px-2 py-6 text-center text-sm">
            A música precisa do servidor do Tavernly configurado.
          </p>
        ) : !queue.length ? (
          <div className="text-muted flex flex-col items-center gap-3 px-4 py-10 text-center text-sm">
            <span className="bg-surface-2 flex size-12 items-center justify-center rounded-2xl">
              <Music className="size-6" />
            </span>
            <p>
              Cole o link de um vídeo ou playlist do YouTube, ou de uma música, álbum ou playlist do
              Spotify, para tocar para todos.
            </p>
            <p className="text-xs">
              Só áudio mostra um player no canto da tela; com vídeo, abre uma watch party no palco.
            </p>
          </div>
        ) : (
          <>
            {item && <NowPlaying item={item} />}
            <div className="mt-4 mb-1 flex items-center justify-between px-1">
              <h3 className="text-muted text-xs font-semibold tracking-wide uppercase">
                Fila {upcoming > 0 && <span className="font-normal">· {upcoming} a seguir</span>}
              </h3>
              <Tooltip content="Para a música para todos e esvazia a fila">
                <button
                  type="button"
                  onClick={musicActions.clear}
                  className="text-muted hover:text-danger text-xs"
                >
                  Limpar
                </button>
              </Tooltip>
            </div>
            <div className="mb-2 flex gap-2 px-1">
              <ModeButton
                icon={<Shuffle />}
                label="Aleatória"
                on={shuffle}
                hint={
                  shuffle
                    ? 'Reprodução aleatória ligada, para todos. Clique para desligar'
                    : 'Ligar a reprodução aleatória, para todos'
                }
                onClick={musicActions.toggleShuffle}
              />
              <ModeButton
                icon={<Repeat />}
                label="Repetir"
                on={repeat}
                hint={
                  repeat
                    ? 'A fila recomeça depois da última, para todos. Clique para desligar'
                    : 'Recomeçar a fila depois da última, para todos'
                }
                onClick={musicActions.toggleRepeat}
              />
            </div>
            <ul aria-label="Fila de músicas" className="flex flex-col">
              {list.map(({ item: q, turn }) => (
                <QueueRow
                  key={q.id}
                  item={q}
                  state={turn < index ? 'played' : turn === index ? 'current' : 'next'}
                />
              ))}
            </ul>
          </>
        )}
      </div>

      <AddMediaDialog
        pending={pending}
        onCancel={() => setPending(null)}
        onChoose={(mode) => {
          if (pending) musicActions.add(pending.res.items, mode, pending.startS)
          setPending(null)
          setUrl('')
        }}
      />
    </>
  )
}

/** Turns a mode of the queue on or off; lit while it is on. */
function ModeButton({
  icon,
  label,
  hint,
  on,
  onClick,
}: {
  icon: ReactNode
  label: string
  hint: string
  on: boolean
  onClick: () => void
}) {
  return (
    <Tooltip content={hint}>
      <button
        type="button"
        aria-pressed={on}
        onClick={onClick}
        className={cn(
          'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors [&_svg]:size-4',
          on
            ? 'bg-accent/15 text-accent hover:bg-accent/25'
            : 'bg-surface-2 text-muted hover:bg-surface-3 hover:text-fg',
        )}
      >
        {icon}
        {label}
      </button>
    </Tooltip>
  )
}

function NowPlaying({ item }: { item: QueueItem }) {
  return (
    <section aria-label="Tocando agora" className="bg-surface-2 rounded-2xl p-3">
      <Cover item={item} className="mb-3 aspect-video w-full rounded-xl" />
      <p className="line-clamp-2 text-sm font-medium">
        {item.spotifyId && <SpotifyIcon className="mr-1.5 size-3.5 align-[-2px]" />}
        {item.title}
      </p>
      <p className="text-muted mt-0.5 flex items-center gap-1 text-xs">
        <ModeIcon mode={item.mode} className="size-3" />
        <span className="truncate">
          {!item.videoId && 'Procurando… · '}
          {item.mode === 'video' ? 'Watch party' : 'Só áudio'} · {item.channel} · por{' '}
          {item.addedByName}
        </span>
      </p>
      <div className="mt-2">
        <ProgressBar />
      </div>
      <div className="mt-1 flex items-center justify-between">
        <VolumeControl />
        <TransportButtons />
      </div>
    </section>
  )
}

function QueueRow({ item, state }: { item: QueueItem; state: 'played' | 'current' | 'next' }) {
  return (
    <li
      className={cn(
        'group hover:bg-surface-2 flex items-center gap-2.5 rounded-xl px-1.5 py-1.5',
        state === 'current' && 'bg-accent/10 hover:bg-accent/15',
        state === 'played' && 'opacity-50 hover:opacity-100',
      )}
    >
      <Cover item={item} className="aspect-video w-16 shrink-0 rounded-md" />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm', state === 'current' && 'text-accent font-medium')}>
          {item.spotifyId && <SpotifyIcon className="mr-1.5 size-3 align-[-1px]" />}
          {item.title}
        </p>
        <p className="text-muted flex items-center gap-1 truncate text-xs">
          <ModeIcon mode={item.mode} className="size-3" />
          <span className="truncate">
            {item.durationS > 0 ? formatTime(item.durationS) : 'ao vivo'}
            {item.spotifyId && ` · ${item.channel}`} · {item.addedByName}
          </span>
        </p>
      </div>
      <div className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        {state !== 'current' && (
          <Tooltip content="Tocar agora">
            <button
              type="button"
              aria-label={`Tocar agora: ${item.title}`}
              onClick={() => musicActions.jump(item.id)}
              className="text-muted hover:bg-surface-3 hover:text-fg rounded-lg p-1.5 [&_svg]:size-4"
            >
              <Play />
            </button>
          </Tooltip>
        )}
        <Tooltip content="Tirar da fila">
          <button
            type="button"
            aria-label={`Tirar da fila: ${item.title}`}
            onClick={() => musicActions.remove(item.id)}
            className="text-muted hover:bg-surface-3 hover:text-danger rounded-lg p-1.5 [&_svg]:size-4"
          >
            <Trash2 />
          </button>
        </Tooltip>
      </div>
    </li>
  )
}
