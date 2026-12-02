import { has, P } from '@share/shared/permissions'
import { SOUNDS_PER_PORTAL, type PortalSound } from '@share/shared/soundboard'
import {
  AudioLines,
  Headphones,
  Loader2,
  Pencil,
  Plus,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import {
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
        ouve antes, só você.
      </p>
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-muted px-1 text-[11px] font-semibold uppercase">{children}</h3>
}

/** A sound of the painel: click plays it for everyone; the corner button plays it only here. */
function SoundTile({ sound, onEdit }: { sound: BoardSound; onEdit?: () => void }) {
  const [pressed, setPressed] = useState(false)
  const previewing = useSoundFx((s) => s.previewing === sound.id)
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
        title={sound.name}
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
      {onEdit && !isBuiltin(sound) && (
        <div className="absolute top-1 left-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <TileAction label="Editar" onClick={onEdit}>
            <Pencil />
          </TileAction>
        </div>
      )}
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

function TileAction({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip content={label}>
      <button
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
