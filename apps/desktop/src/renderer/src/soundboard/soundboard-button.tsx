import { has, P } from '@share/shared/permissions'
import { SOUNDS_PER_PORTAL, type PortalSound } from '@share/shared/soundboard'
import {
  AudioLines,
  Headphones,
  Keyboard,
  Loader2,
  Pencil,
  Plus,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useState, type ComponentProps } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Kbd,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
  Tooltip,
} from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { PanelButton } from '@/call/panel-button'
import { useAuth } from '@/stores/auth'
import { usePortals } from '@/stores/portals'
import { usePrefs } from '@/stores/prefs'
import { BUILTIN_SOUNDS, isBuiltin, type BoardSound } from './builtin-sounds'
import { SoundDialog } from './sound-dialog'
import { bindSoundHotkey, hotkeyConflict, unbindSoundHotkey } from './sound-hotkeys'
import { stopAllSounds, stopPreview } from './sound-player'
import { useSoundFx, useSounds } from './sound-store'
import { soundboard } from './use-soundboard'

const NO_SOUNDS: PortalSound[] = []

type Editing = { mode: 'add' } | { mode: 'edit'; sound: PortalSound } | null

/** The voice panel's "Painel de sons" button: the Portal's sounds, to play for everyone in the call. */
export function SoundboardButton({ portalId }: { portalId: string }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Editing>(null)
  const me = useAuth((s) => s.profile?.id)
  const bits = usePortals((s) => s.portals.find((p) => p.id === portalId)?.permissions ?? 0)
  const canUpload = has(bits, P.UPLOAD_SOUNDS)
  const canManage = (sound: PortalSound) =>
    has(bits, P.MANAGE_MEDIA) || (!!me && sound.createdBy === me)

  const show = (next: boolean) => {
    // A preview is for picking a sound: it ends with the painel.
    if (!next) stopPreview()
    setOpen(next)
  }

  const edit = (next: Editing) => {
    show(false)
    setEditing(next)
  }

  return (
    <>
      <Popover open={open} onOpenChange={show}>
        <PopoverTrigger asChild>
          <PanelButton label="Painel de sons" active={open}>
            <AudioLines />
          </PanelButton>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-[360px] p-0">
          <SoundboardPanel
            portalId={portalId}
            canManage={canManage}
            onAdd={canUpload ? () => edit({ mode: 'add' }) : undefined}
            onEdit={(sound) => edit({ mode: 'edit', sound })}
          />
        </PopoverContent>
      </Popover>
      {editing && (
        <SoundDialog
          portalId={portalId}
          editing={editing.mode === 'edit' ? editing.sound : undefined}
          canDelete={editing.mode === 'edit' && canManage(editing.sound)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function SoundboardPanel({
  portalId,
  canManage,
  onAdd,
  onEdit,
}: {
  portalId: string
  canManage: (sound: PortalSound) => boolean
  /** Missing without Enviar sons. */
  onAdd?: () => void
  onEdit: (sound: PortalSound) => void
}) {
  const sounds = useSounds((s) => s.byPortal[portalId] ?? NO_SOUNDS)
  const loaded = useSounds((s) => portalId in s.byPortal)
  const playing = useSoundFx((s) => s.playing > 0)
  const { enabled, volume } = usePrefs((s) => s.soundboard)
  const setSoundboard = usePrefs((s) => s.setSoundboard)

  // Someone may have added or changed sounds since: refresh when opened.
  useEffect(() => {
    void useSounds.getState().load(portalId)
  }, [portalId])

  return (
    <div className="flex flex-col">
      <div className="border-border flex items-center gap-2 border-b px-4 py-3">
        <h2 className="flex-1 text-sm font-semibold">Painel de sons</h2>
        {playing && (
          <Tooltip content="Parar os sons (só para você)">
            <button
              type="button"
              aria-label="Parar os sons"
              onClick={stopAllSounds}
              className="text-muted hover:bg-surface-2 hover:text-fg rounded-lg p-1.5"
            >
              <Square className="size-4" />
            </button>
          </Tooltip>
        )}
        <Tooltip content={enabled ? 'Não ouvir os sons' : 'Ouvir os sons'}>
          <button
            type="button"
            aria-label={enabled ? 'Não ouvir os sons' : 'Ouvir os sons'}
            aria-pressed={!enabled}
            onClick={() => {
              if (enabled) stopAllSounds()
              setSoundboard({ enabled: !enabled })
            }}
            className={cn(
              'hover:bg-surface-2 rounded-lg p-1.5',
              enabled ? 'text-muted hover:text-fg' : 'text-danger',
            )}
          >
            {enabled ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
        </Tooltip>
        <Slider
          className="w-24"
          value={[volume]}
          min={0}
          max={1}
          step={0.01}
          disabled={!enabled}
          onValueChange={([v]) => setSoundboard({ volume: v ?? volume })}
          thumbLabel="Volume do painel de sons"
        />
      </div>

      <div className="flex max-h-[420px] flex-col gap-4 overflow-y-auto p-3">
        <section className="flex flex-col gap-2">
          <SectionTitle>Do Portal</SectionTitle>
          {!loaded ? (
            <div className="text-muted flex justify-center py-6">
              <Loader2 className="size-5 animate-spin" aria-label="Carregando" />
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {sounds.map((sound) => (
                <SoundTile
                  key={sound.id}
                  sound={sound}
                  onEdit={canManage(sound) ? () => onEdit(sound) : undefined}
                />
              ))}
              {onAdd && sounds.length < SOUNDS_PER_PORTAL && (
                <button
                  type="button"
                  onClick={onAdd}
                  className="border-border text-muted hover:border-accent hover:text-fg flex h-16 flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-xs transition-colors"
                >
                  <Plus className="size-4" />
                  Adicionar
                </button>
              )}
            </div>
          )}
          {loaded && !sounds.length && (
            <p className="text-muted px-2 text-center text-xs">
              Suba seus próprios áudios curtos, como um MP3 baixado do MyInstants.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SectionTitle>Padrão</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            {BUILTIN_SOUNDS.map((sound) => (
              <SoundTile key={sound.id} sound={sound} />
            ))}
          </div>
        </section>
      </div>

      <p className="border-border text-muted border-t px-4 py-2 text-[11px]">
        Clique para tocar para todos na voz. Em{' '}
        <Headphones className="inline size-3 align-[-2px]" aria-label="Ouvir só para mim" /> você
        ouve antes, só você. Em{' '}
        <Keyboard className="inline size-3 align-[-2px]" aria-label="Atalho" /> você escolhe um
        atalho, que funciona até com o Tavernly na bandeja.
      </p>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-muted px-1 text-[11px] font-semibold uppercase">{children}</h3>
}

/**
 * A sound of the painel: click plays it for everyone; the corner buttons play
 * it only here, edit it and set its shortcut (whose label shows on the tile).
 */
function SoundTile({ sound, onEdit }: { sound: BoardSound; onEdit?: () => void }) {
  const [pressed, setPressed] = useState(false)
  const previewing = useSoundFx((s) => s.previewing === sound.id)
  const shortcut = usePrefs((s) => s.soundboard.hotkeys[sound.id]?.hotkey.label)
  const play = () => {
    if (!soundboard.play(sound)) return
    setPressed(true)
    setTimeout(() => setPressed(false), 300)
  }
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={play}
        title={shortcut ? `${sound.name} · ${shortcut}` : sound.name}
        className={cn(
          'bg-surface-2 hover:bg-surface-3 flex h-16 w-full flex-col items-center justify-center gap-1 rounded-xl px-2 text-xs transition-all active:scale-95',
          pressed && 'ring-accent ring-2',
        )}
      >
        <span className="text-xl leading-none" aria-hidden="true">
          {sound.emoji ?? <AudioLines className="text-muted size-5" />}
        </span>
        <span className="w-full truncate px-3 text-center">{sound.name}</span>
      </button>
      {shortcut && (
        <span className="bg-surface/70 text-muted pointer-events-none absolute top-1.5 left-1 max-w-[calc(100%-2.25rem)] truncate rounded px-1 font-mono text-[9px] transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 group-has-[[data-state=open]]:opacity-0">
          {shortcut}
        </span>
      )}
      <div className="absolute top-1 left-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
        {onEdit && !isBuiltin(sound) && (
          <TileAction label="Editar" onClick={onEdit}>
            <Pencil />
          </TileAction>
        )}
        <SoundHotkeyButton sound={sound} />
      </div>
      <div className="absolute top-1 right-1">
        <TileAction
          label={previewing ? 'Parar a prévia' : 'Ouvir só para mim'}
          active={previewing}
          onClick={() => soundboard.togglePreview(sound)}
        >
          {previewing ? <Square /> : <Headphones />}
        </TileAction>
      </div>
    </div>
  )
}

/**
 * The tile's "Atalho" button: records a global shortcut for the sound (the
 * main process watches the keys), changes it or removes it.
 */
function SoundHotkeyButton({ sound }: { sound: BoardSound }) {
  const [open, setOpen] = useState(false)
  const [recording, setRecording] = useState(false)
  const current = usePrefs((s) => s.soundboard.hotkeys[sound.id]?.hotkey)

  // Closing the popover (or the painel) mid-recording cancels it.
  useEffect(() => {
    if (!recording) return
    return () => void window.share.soundHotkeys.cancelRecord()
  }, [recording])

  const record = async () => {
    setRecording(true)
    try {
      const result = await window.share.soundHotkeys.record()
      if (result.status === 'rejected') {
        toast.error(`${result.label} sozinho não vale`, {
          description:
            'Use junto com Ctrl, Alt ou Shift, ou uma tecla F1–F24 ou do teclado numérico.',
        })
        return
      }
      if (result.status !== 'ok') return
      const conflict = hotkeyConflict(result.hotkey)
      if (conflict) {
        toast.error(conflict)
        return
      }
      const previous = bindSoundHotkey(sound, result.hotkey)
      if (previous) toast(`${result.hotkey.label} saiu de “${previous}”`)
      setOpen(false)
    } finally {
      setRecording(false)
    }
  }

  const show = (next: boolean) => {
    setOpen(next)
    if (!next) setRecording(false)
    // No shortcut yet: opening is choosing one.
    else if (!current) void record()
  }

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>
        <TileAction label={current ? `Atalho: ${current.label}` : 'Escolher atalho'} active={open}>
          <Keyboard />
        </TileAction>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="flex w-64 flex-col gap-3 p-3"
        // While recording, keys are the shortcut: they don't press the buttons
        // here nor reach the call's own shortcuts (Esc still closes).
        onKeyDownCapture={(e) => {
          if (!recording || e.key === 'Escape') return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <div className="flex flex-col gap-1">
          <p className="truncate text-sm font-medium">
            Atalho de {sound.emoji ? `${sound.emoji} ` : ''}
            {sound.name}
          </p>
          {recording ? (
            <p className="text-accent text-xs">Pressione o atalho… (Esc cancela)</p>
          ) : current ? (
            <div>
              <Kbd>{current.label}</Kbd>
            </div>
          ) : (
            <p className="text-muted text-xs">Sem atalho.</p>
          )}
        </div>
        <p className="text-muted text-[11px]">
          Uma combinação como Ctrl+Alt+1, uma tecla F1–F24 ou do teclado numérico, ou um botão
          lateral do mouse. Funciona durante a voz, mesmo com outro app em foco ou o Tavernly na
          bandeja.
        </p>
        <div className="flex justify-end gap-2">
          {current && !recording && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                unbindSoundHotkey(sound.id)
                setOpen(false)
              }}
            >
              Remover
            </Button>
          )}
          <Button
            size="sm"
            variant={recording ? 'primary' : 'secondary'}
            onClick={() =>
              recording ? void window.share.soundHotkeys.cancelRecord() : void record()
            }
          >
            {recording ? 'Cancelar' : current ? 'Trocar' : 'Gravar'}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** A small corner button of a tile. Extra props (e.g. from a PopoverTrigger) reach the button. */
function TileAction({
  label,
  active,
  onClick,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'children' | 'onClick'> & {
  label: string
  active?: boolean
  onClick?: ComponentProps<'button'>['onClick']
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <button
        {...props}
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          'flex size-6 items-center justify-center rounded-md transition-colors [&_svg]:size-3.5',
          active
            ? 'bg-accent text-accent-fg'
            : 'bg-surface/70 text-muted hover:bg-surface hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tooltip>
  )
}
