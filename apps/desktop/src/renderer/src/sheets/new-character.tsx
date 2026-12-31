import { CHARACTER_NAME_MAX } from '@share/shared/sheet'
import type { TableDetail } from '@share/shared/table'
import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Field, Input, Select } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'

/** "Para quem?": the Mestre themselves. */
const MINE = 'mine'

/**
 * Novo personagem (B17): pick one of the sheets the Mestre published at this
 * mesa and give the character a name. The Mestre may make it for a Jogador.
 */
export function NewCharacterDialog({
  table,
  open,
  onClose,
  onCreated,
}: {
  table: TableDetail
  open: boolean
  onClose: () => void
  /** Where to show the new character. */
  onCreated: (characterId: string) => void
}) {
  const sheets = useTableSheets(table.channelId).filter((s) => s.state === 'published')
  const myId = useAuth((s) => s.profile?.id ?? '')
  const mine = useTableCharacters(table.channelId).filter((c) => c.ownerId === myId)
  const isMestre = table.me?.tag === 'mestre'
  const players = isMestre ? table.members.filter((m) => m.tag === 'jogador') : []
  const [picked, setPicked] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [forWhom, setForWhom] = useState<string | null>(null)
  const owner = players.find((m) => m.userId === forWhom) ?? null
  const [busy, setBusy] = useState(false)
  const chosen =
    picked && sheets.some((s) => s.template.id === picked)
      ? picked
      : (sheets[0]?.template.id ?? null)

  const start = async () => {
    if (!chosen || !name.trim()) return
    setBusy(true)
    try {
      const created = await sheetApi.createCharacter(
        table.channelId,
        chosen,
        name.trim(),
        owner?.userId,
      )
      const store = useSheets.getState()
      store.setCharacter(created)
      await store.loadTableCharacters(table.channelId)
      onClose()
      setName('')
      setForWhom(null)
      onCreated(created.character.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não deu para criar o personagem.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <DialogContent
          title={isMestre ? 'Nova ficha' : mine.length ? 'Novo personagem' : 'Criar ficha'}
          description={
            isMestre
              ? `${table.name} · para um NPC seu ou para um jogador`
              : `${table.name} · com qual ficha você quer jogar?`
          }
          className="w-[min(560px,calc(100vw-2rem))]"
        >
          <form
            className="flex flex-col gap-5 px-6 pb-6"
            onSubmit={(e) => {
              e.preventDefault()
              void start()
            }}
          >
            {sheets.length === 0 ? (
              <p className="text-muted text-sm">
                O Mestre ainda não publicou nenhuma ficha nesta mesa. Fichas em rascunho só aparecem
                aqui quando forem publicadas.
              </p>
            ) : (
              <div role="radiogroup" aria-label="Ficha" className="flex flex-col gap-2">
                {sheets.map((s) => {
                  const on = chosen === s.template.id
                  return (
                    <button
                      key={s.template.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setPicked(s.template.id)}
                      className={cn(
                        'border-border flex items-center gap-3 rounded-xl border p-3 text-left',
                        on ? 'border-accent bg-accent/10' : 'hover:bg-surface-2',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-5 shrink-0 items-center justify-center rounded-full border',
                          on ? 'border-accent bg-accent text-accent-fg' : 'border-border',
                        )}
                      >
                        {on && <Check className="size-3" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{s.template.name}</span>
                        <span className="text-muted block text-xs">
                          {`Folha de ${s.template.layout.pages} ${s.template.layout.pages === 1 ? 'página' : 'páginas'} · as rolagens e os cálculos já funcionam`}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
            <Field label="Nome do personagem">
              <Input
                autoFocus
                value={name}
                maxLength={CHARACTER_NAME_MAX}
                placeholder="Ex.: Lyra Vento-Agudo"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            {isMestre ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Para quem?</span>
                <Select
                  aria-label="Para quem?"
                  value={owner?.userId ?? MINE}
                  onValueChange={(v) => setForWhom(v === MINE ? null : v)}
                  options={[
                    { value: MINE, label: 'Você (Mestre)' },
                    ...players.map((m) => ({ value: m.userId, label: m.nickname })),
                  ]}
                />
                <span className="text-muted text-xs">
                  {owner
                    ? `${owner.nickname} vai ver e editar a ficha. Você também.`
                    : 'Só você vê. Depois dá para passar a ficha para um jogador.'}
                </span>
              </div>
            ) : (
              <p className="text-muted text-xs">
                {mine.length
                  ? `Seus personagens aqui: ${mine.map((c) => c.name).join(', ')}.`
                  : 'Seus personagens aqui: nenhum ainda. Este vai ser o primeiro.'}{' '}
                Quando terminar, envie a ficha para o Mestre aprovar.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !chosen || !name.trim()}>
                {busy && <Loader2 className="animate-spin" />}{' '}
                {isMestre ? 'Criar ficha' : 'Começar personagem'}
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}
