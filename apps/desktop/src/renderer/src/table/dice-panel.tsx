import { parseDice } from '@share/shared/dice'
import { canRoll, canRollSecret, TABLE_SYSTEMS, type TableDetail } from '@share/shared/table'
import { Dices, EyeOff, Loader2, Volume2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { RollDetail } from '@/room/roll-card'
import { usePrefs } from '@/stores/prefs'
import { useTables } from '@/stores/tables'
import { rollAtTable } from './table-rolls'

/**
 * Rolling at the mesa: the main system's quick rolls, any expression, and the
 * Mestre's hidden rolls. Results land in the mesa chat for everyone.
 */
export function DicePanel({ table }: { table: TableDetail }) {
  const [expr, setExpr] = useState('')
  const [label, setLabel] = useState('')
  const [secret, setSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  const secretRolls = useTables((s) => s.secretRolls)
  const mine = useMemo(
    () => secretRolls.filter((r) => r.channelId === table.channelId),
    [secretRolls, table.channelId],
  )
  const system = TABLE_SYSTEMS[table.systems[0] ?? 'dnd5e']
  const mayRoll = canRoll(table.me)
  const maySecret = canRollSecret(table.me)

  const roll = async (e: string, l?: string) => {
    if (!parseDice(e)) {
      toast.error('Expressão inválida. Exemplos: 1d20+5, 2d6, 2d20kh1.')
      return
    }
    setBusy(true)
    await rollAtTable(table.channelId, e, l, maySecret && secret)
    setBusy(false)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (expr.trim()) void roll(expr.trim(), label)
  }

  if (!mayRoll) {
    return (
      <div className="text-muted flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm">
        <Dices className="size-8 opacity-60" />
        Espectadores acompanham as rolagens no chat. O Mestre pode te sentar à mesa como Jogador.
        <ScreenDice />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3">
      <section>
        <h3 className="text-muted mb-2 text-[11px] font-semibold tracking-widest uppercase">
          Rolagem rápida · {system.name}
        </h3>
        <div className="grid grid-cols-2 gap-1.5">
          {system.quick.map((q) => (
            <button
              key={q.label}
              type="button"
              disabled={busy}
              onClick={() => void roll(q.expr, q.label)}
              className="border-border bg-surface-2 hover:border-accent/60 hover:bg-surface-3 flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-50"
            >
              <span className="text-sm font-medium">{q.label}</span>
              <span className="text-muted font-mono text-[11px]">{q.expr}</span>
            </button>
          ))}
        </div>
      </section>

      <form onSubmit={submit} className="flex flex-col gap-2">
        <h3 className="text-muted text-[11px] font-semibold tracking-widest uppercase">Rolar</h3>
        <Input
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          placeholder="1d20+5"
          aria-label="Expressão de dados"
          className="font-mono"
        />
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Para quê? (ex.: Ataque)"
          aria-label="Rótulo da rolagem"
          maxLength={80}
        />
        {maySecret && (
          <label className="text-muted flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={secret}
              onChange={(e) => setSecret(e.target.checked)}
              className="accent-[var(--color-accent)]"
            />
            <EyeOff className="size-4" /> Rolar oculto (só você vê)
          </label>
        )}
        <Button type="submit" variant="primary" disabled={busy || !expr.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : <Dices />}{' '}
          {secret && maySecret ? 'Rolar oculto' : 'Rolar'}
        </Button>
      </form>

      <ScreenDice />

      {mine.length > 0 && (
        <section>
          <h3 className="text-muted mb-2 text-[11px] font-semibold tracking-widest uppercase">
            Ocultas · só você vê
          </h3>
          <ul className="flex flex-col gap-1.5">
            {mine
              .slice()
              .reverse()
              .map((r) => (
                <li key={r.id} className={cn('border-border rounded-xl border px-3 py-2 text-xs')}>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{r.label ?? r.expr}</span>
                    <span className="text-muted">{r.from}</span>
                    <span className="font-display text-accent ml-auto text-lg font-bold">
                      {r.result.total}
                    </span>
                  </div>
                  <RollDetail result={r.result} className="mt-1" />
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** Dice rolling on screen (each person chooses): on or off, their sound and how loud. */
function ScreenDice() {
  const dice = usePrefs((s) => s.dice)
  const set = usePrefs((s) => s.setDice)
  return (
    <section className="border-border flex w-full flex-col gap-2 border-t pt-3 text-left text-sm">
      <h3 className="text-muted text-[11px] font-semibold tracking-widest uppercase">
        Dados na tela
      </h3>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={dice.animate}
          onChange={(e) => set({ animate: e.target.checked })}
          className="accent-[var(--color-accent)]"
        />
        Ver os dados rolando (3D)
      </label>
      <label className={cn('flex items-center gap-2', !dice.animate && 'opacity-50')}>
        <input
          type="checkbox"
          checked={dice.sound}
          disabled={!dice.animate}
          onChange={(e) => set({ sound: e.target.checked })}
          className="accent-[var(--color-accent)]"
        />
        Som dos dados
      </label>
      <label
        className={cn(
          'flex items-center gap-2',
          (!dice.animate || !dice.sound) && 'pointer-events-none opacity-50',
        )}
      >
        <Volume2 className="text-muted size-4" />
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={dice.volume}
          aria-label="Volume dos dados"
          onChange={(e) => set({ volume: Number(e.target.value) })}
          className="flex-1"
        />
        <span className="text-muted w-9 text-right text-xs tabular-nums">
          {Math.round(dice.volume * 100)}%
        </span>
      </label>
    </section>
  )
}
