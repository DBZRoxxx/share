import { canRoll, type TableDetail } from '@share/shared/table'
import { Play, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ColorChoice } from '@/components/color-choice'
import { Button } from '@/components/ui/button'
import { Slider, Switch } from '@/components/ui/primitives'
import { tableApi } from '@/lib/table-api'
import { diceVolume, usePrefs } from '@/stores/prefs'
import { useTables } from '@/stores/tables'
import { DEFAULT_DICE_COLOR, DICE_COLORS, diceInk } from './dice-color'

/** Dragging over the color wheel saves only where it stops. */
const SAVE_DELAY_MS = 500

/**
 * The user's own dice at a mesa: their color, which everyone sees, and how
 * loud all dice are on this computer.
 */
export function MyDice({ table }: { table: TableDetail }) {
  const id = table.channelId
  const dice = usePrefs((s) => s.dice)
  const setDice = usePrefs((s) => s.setDice)
  const volume = diceVolume(dice, id)
  const setVolume = (v: number) => setDice({ volumes: { ...dice.volumes, [id]: v } })
  return (
    <div className="flex flex-col gap-6">
      {canRoll(table.me) && <DiceColor table={table} />}
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Volume dos dados nesta mesa</h3>
        <p className="text-muted text-xs">
          Vale só para você, neste computador, para os seus dados e os dos outros.
        </p>
        <div className="flex items-center gap-3">
          {volume > 0 ? (
            <Volume2 className="text-muted size-4 shrink-0" />
          ) : (
            <VolumeX className="text-muted size-4 shrink-0" />
          )}
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={[volume]}
            thumbLabel="Volume dos dados nesta mesa"
            onValueChange={([v]) => setVolume(v ?? 0)}
          />
          <span className="text-muted w-10 shrink-0 text-right text-xs tabular-nums">
            {volume > 0 ? `${Math.round(volume * 100)}%` : 'Mudo'}
          </span>
          <Button size="sm" disabled={volume === 0} onClick={() => playSample(volume)}>
            <Play /> Ouvir
          </Button>
        </div>
      </section>
      <section className="border-border flex items-center justify-between gap-4 border-t pt-5">
        <div>
          <h3 className="text-sm font-semibold">Ver os dados rolando (3D)</h3>
          <p className="text-muted text-xs">
            Sem eles, as rolagens aparecem só no chat e sem som. Vale para todas as mesas neste
            computador.
          </p>
        </div>
        <Switch
          checked={dice.animate}
          aria-label="Ver os dados rolando (3D)"
          onCheckedChange={(animate) => setDice({ animate })}
        />
      </section>
    </div>
  )
}

function playSample(volume: number) {
  const sound = new Audio('./dice/sounds/dicehit/dicehit_plastic1.mp3')
  sound.volume = volume
  void sound.play().catch(() => undefined)
}

function DiceColor({ table }: { table: TableDetail }) {
  const id = table.channelId
  const saved = table.members.find((m) => m.userId === table.me?.userId)?.diceColor ?? null
  /** Chosen here and not saved yet (undefined: nothing). */
  const [draft, setDraft] = useState<string | null | undefined>(undefined)
  const waiting = useRef<string | null | undefined>(undefined)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    const diceColor = waiting.current
    if (diceColor === undefined) return
    waiting.current = undefined
    void tableApi
      .me(id, { diceColor })
      .then((d) => useTables.getState().set(d))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Não deu certo.'))
      // Another color may have been chosen meanwhile.
      .finally(() => setDraft(waiting.current))
  }, [id])
  // Closing the settings saves what was just chosen.
  useEffect(() => save, [save])

  const choose = (color: string | null) => {
    setDraft(color)
    waiting.current = color
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_DELAY_MS)
  }

  const color = draft === undefined ? saved : draft
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Cor dos seus dados</h3>
      <p className="text-muted text-xs">Todos na mesa veem os seus dados rolarem nesta cor.</p>
      <div className="flex items-center gap-5">
        <DicePreview color={color ?? DEFAULT_DICE_COLOR} />
        <ColorChoice
          value={color}
          onChange={choose}
          colors={DICE_COLORS}
          none="Cor padrão"
          usual={DEFAULT_DICE_COLOR}
        />
      </div>
    </section>
  )
}

/** A d20 in the chosen color, seen from above. */
function DicePreview({ color }: { color: string }) {
  const ink = diceInk(color)
  return (
    <svg viewBox="0 0 100 100" className="size-20 shrink-0 drop-shadow-lg" aria-hidden="true">
      <polygon points="50,3 91,27 91,73 50,97 9,73 9,27" fill={color} />
      {/* The faces around the front one, a little lighter above and darker below. */}
      <polygon points="50,3 91,27 77,64 50,18" fill="#fff" opacity="0.14" />
      <polygon points="50,3 9,27 23,64 50,18" fill="#fff" opacity="0.24" />
      <polygon points="23,64 77,64 50,97" fill="#000" opacity="0.22" />
      <polygon points="77,64 91,73 50,97" fill="#000" opacity="0.32" />
      <polygon points="23,64 9,73 50,97" fill="#000" opacity="0.28" />
      <g fill="none" stroke={ink} strokeOpacity="0.35" strokeWidth="1.2" strokeLinejoin="round">
        <polygon points="50,18 77,64 23,64" />
        <polygon points="50,3 91,27 91,73 50,97 9,73 9,27" />
        <path d="M50 3V18M91 27 50 18 9 27M91 27 77 64 91 73M9 27 23 64 9 73M23 64 50 97 77 64" />
      </g>
      <text
        x="50"
        y="56"
        textAnchor="middle"
        fontSize="22"
        fontWeight="700"
        fill={ink}
        fontFamily="inherit"
      >
        20
      </text>
    </svg>
  )
}
