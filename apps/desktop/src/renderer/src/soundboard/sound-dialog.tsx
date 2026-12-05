import {
  SOUND_MAX_BYTES,
  SOUND_MAX_MS,
  SOUND_NAME_MAX,
  soundNameSchema,
  soundPath,
  soundTypeOf,
  type PortalSound,
  type SoundType,
} from '@share/shared/soundboard'
import { FileAudio, Loader2, Play, SmilePlus, Square, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
} from '@/components/ui/primitives'
import { soundApi } from '@/lib/sound-api'
import { EmojiPicker } from '@/room/emoji-picker'
import {
  decodeFile,
  forgetSound,
  previewBuffer,
  soundBuffer,
  soundGain,
  stopPreview,
} from './sound-player'
import { unbindSoundHotkey } from './sound-hotkeys'
import { useSoundFx, useSounds } from './sound-store'
import { encodeWav } from './wav'

interface Picked {
  file: File
  type: SoundType
  buffer: AudioBuffer
}

/** Files bigger than a sound may be are still taken: the app cuts them down to a WAV. */
const PICK_MAX_BYTES = 25 * 1024 * 1024
const MAX_S = SOUND_MAX_MS / 1000
/** The preview of this dialog, in `useSoundFx.previewing`. */
const PREVIEW_KEY = 'sound-dialog'

const seconds = (s: number) => `${s.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`

/** Checks a picked file: a sound we can read. Throws what is wrong. */
async function readPick(file: File): Promise<Picked> {
  const type = soundTypeOf(file.name, file.type)
  if (!type) throw new Error('Use um áudio MP3, OGG, WAV, WebM, M4A ou FLAC.')
  if (file.size > PICK_MAX_BYTES) {
    throw new Error(`O arquivo passa de ${PICK_MAX_BYTES / 1024 / 1024} MB.`)
  }
  const buffer = await decodeFile(file).catch(() => {
    throw new Error('Não deu para ler esse áudio.')
  })
  return { file, type, buffer }
}

/** Whether the file goes as it is, or the stretch chosen is cut into a WAV. */
function needsCut({ file, buffer }: Picked) {
  return buffer.duration > MAX_S + 0.05 || file.size > SOUND_MAX_BYTES
}

/** What gets uploaded for the picked file, from `start` s. */
function fileToUpload(picked: Picked, start: number): { file: File; type: SoundType; ms: number } {
  const length = Math.min(MAX_S, picked.buffer.duration - start)
  if (!needsCut(picked)) return { file: picked.file, type: picked.type, ms: length * 1000 }
  const wav = encodeWav(picked.buffer, start, length)
  if (wav.byteLength > SOUND_MAX_BYTES) throw new Error('O trecho ficou grande demais para enviar.')
  const name = `${picked.file.name.replace(/\.[^.]+$/, '') || 'som'}.wav`
  return {
    file: new File([wav], name, { type: 'audio/wav' }),
    type: 'audio/wav',
    ms: length * 1000,
  }
}

/**
 * Adds a sound to the Portal's painel (`editing` absent), or changes one:
 * name, emoji and how loud it plays for everyone.
 */
export function SoundDialog({
  portalId,
  editing,
  canDelete,
  onClose,
}: {
  portalId: string
  editing?: PortalSound
  canDelete?: boolean
  onClose: () => void
}) {
  const [picked, setPicked] = useState<Picked | null>(null)
  /** Where the stretch starts, in seconds, for a file longer than a sound may be. */
  const [start, setStart] = useState(0)
  const previewing = useSoundFx((s) => s.previewing === PREVIEW_KEY)
  const [name, setName] = useState(editing?.name ?? '')
  const [emoji, setEmoji] = useState<string | null>(editing?.emoji ?? null)
  const [volume, setVolume] = useState(editing?.volume ?? 1)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const parsedName = soundNameSchema.safeParse(name)
  const ready = parsedName.success && (editing || picked) && !busy
  const duration = picked?.buffer.duration ?? 0
  const long = duration > MAX_S + 0.05
  const length = Math.min(MAX_S, duration - start)

  // The dialog's preview ends with it.
  useEffect(
    () => () => {
      if (useSoundFx.getState().previewing === PREVIEW_KEY) stopPreview()
    },
    [],
  )

  const pick = async (file: File | undefined) => {
    if (!file) return
    try {
      const result = await readPick(file)
      if (useSoundFx.getState().previewing === PREVIEW_KEY) stopPreview()
      setPicked(result)
      setStart(0)
      if (!name.trim()) {
        setName(file.name.replace(/\.[^.]+$/, '').slice(0, SOUND_NAME_MAX))
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Arquivo inválido.')
    }
  }

  /** Plays what would be sent, at the volume set here, only for this user. */
  const playPreview = (from = start) => {
    const playing = picked
      ? previewBuffer(PREVIEW_KEY, picked.buffer, soundGain(volume), {
          offset: from,
          seconds: Math.min(MAX_S, duration - from),
        })
      : editing
        ? previewBuffer(PREVIEW_KEY, soundBuffer(editing), soundGain(volume))
        : null
    playing?.catch((error: unknown) =>
      toast.error(error instanceof Error ? error.message : 'Não deu para tocar o som.'),
    )
  }
  const togglePreview = () => (previewing ? stopPreview() : playPreview())

  const save = async () => {
    if (!ready || !parsedName.success) return
    setBusy(true)
    try {
      if (editing) {
        const sound = await soundApi.update(portalId, editing.id, {
          name: parsedName.data,
          emoji,
          volume,
        })
        useSounds.getState().upsert(sound)
      } else if (picked) {
        const id = crypto.randomUUID()
        const upload = fileToUpload(picked, start)
        setProgress(0)
        const pathname = await soundApi.uploadFile(
          portalId,
          soundPath(portalId, id, upload.file.name),
          upload.file,
          upload.type,
          setProgress,
        )
        const sound = await soundApi.register(portalId, {
          id,
          name: parsedName.data,
          emoji,
          volume,
          durationMs: Math.max(1, Math.min(SOUND_MAX_MS, Math.round(upload.ms))),
          pathname,
        })
        useSounds.getState().upsert(sound)
        toast.success(`“${sound.name}” está no painel de sons.`)
      }
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para salvar o som.')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const remove = async () => {
    if (!editing) return
    setBusy(true)
    try {
      await soundApi.remove(portalId, editing.id)
      useSounds.getState().remove(portalId, editing.id)
      forgetSound(editing.id)
      unbindSoundHotkey(editing.id)
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não deu para apagar o som.')
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={editing ? 'Editar som' : 'Adicionar som'}
        description={
          editing
            ? undefined
            : `Um áudio seu, como um MP3 baixado do MyInstants. Toca até ${seconds(MAX_S)}: de um mais longo, você escolhe o trecho. Fica no Portal para todos usarem nas vozes.`
        }
        className="w-[min(440px,calc(100vw-2rem))]"
      >
        <form
          className="flex flex-col gap-4 px-6 pb-6"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          {!editing && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="audio/*,.mp3,.ogg,.opus,.wav,.webm,.m4a,.flac"
                hidden
                onChange={(e) => {
                  void pick(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={busy}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  void pick(e.dataTransfer.files[0])
                }}
                className="border-border hover:border-accent hover:bg-surface-2 flex items-center gap-3 rounded-xl border border-dashed p-4 text-left transition-colors"
              >
                <span className="bg-surface-2 text-accent flex size-10 shrink-0 items-center justify-center rounded-xl">
                  {picked ? <FileAudio className="size-5" /> : <Upload className="size-5" />}
                </span>
                <span className="min-w-0 text-sm">
                  {picked ? (
                    <>
                      <span className="block truncate font-medium">{picked.file.name}</span>
                      <span className="text-muted">{seconds(duration)} · clique para trocar</span>
                    </>
                  ) : (
                    <>
                      <span className="block font-medium">Escolher arquivo de áudio</span>
                      <span className="text-muted">ou arraste para cá</span>
                    </>
                  )}
                </span>
              </button>
              {picked && long && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Trecho</span>
                  <Slider
                    value={[start]}
                    min={0}
                    max={Math.max(0, duration - MAX_S)}
                    step={0.1}
                    onValueChange={([v]) => setStart(v ?? 0)}
                    onValueCommit={([v]) => playPreview(v ?? 0)}
                    thumbLabel="Início do trecho"
                  />
                  <span className="text-muted text-xs">
                    De {seconds(start)} a {seconds(start + length)}. O áudio tem {seconds(duration)}{' '}
                    e o painel toca até {seconds(MAX_S)}.
                  </span>
                </div>
              )}
            </>
          )}

          <div className="flex items-end gap-2">
            <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label={emoji ? `Emoji: ${emoji}` : 'Escolher emoji'}
                  className="border-border bg-surface-2 hover:border-surface-3 mb-6 flex size-10 shrink-0 items-center justify-center rounded-xl border text-xl"
                >
                  {emoji ?? <SmilePlus className="text-muted size-5" />}
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="overflow-hidden p-0">
                <EmojiPicker
                  onPick={(e) => {
                    setEmoji(e)
                    setEmojiOpen(false)
                  }}
                />
              </PopoverContent>
            </Popover>
            <div className="flex-1">
              <Field label="Nome" hint={`${Array.from(name).length}/${SOUND_NAME_MAX}`}>
                <Input
                  value={name}
                  maxLength={SOUND_NAME_MAX}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ba dum tss"
                  autoFocus={!!editing}
                />
              </Field>
            </div>
            {emoji && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Tirar o emoji"
                className="mb-6"
                onClick={() => setEmoji(null)}
              >
                <X />
              </Button>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Volume para todos</span>
            <div className="flex items-center gap-3">
              <Slider
                value={[volume]}
                min={0}
                max={1}
                step={0.01}
                onValueChange={([v]) => setVolume(v ?? 1)}
                thumbLabel="Volume do som"
              />
              <span className="text-muted w-10 text-right text-xs tabular-nums">
                {Math.round(volume * 100)}%
              </span>
              <Button
                type="button"
                size="sm"
                variant={previewing ? 'primary' : 'secondary'}
                aria-pressed={previewing}
                disabled={!picked && !editing}
                onClick={togglePreview}
              >
                {previewing ? <Square /> : <Play />}
                {previewing ? 'Parar' : 'Prévia'}
              </Button>
            </div>
          </div>

          <div className="mt-2 flex items-center gap-2">
            {editing && canDelete && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void remove()}>
                <Trash2 className="text-danger" /> Apagar
              </Button>
            )}
            <div className="flex-1" />
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={!ready}>
              {busy && <Loader2 className="animate-spin" />}
              {progress !== null && progress < 100
                ? `Enviando ${Math.round(progress)}%`
                : editing
                  ? 'Salvar'
                  : 'Adicionar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
