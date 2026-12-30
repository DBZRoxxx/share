import { CHARACTER_NAME_MAX } from '@share/shared/sheet'
import type { TableDetail } from '@share/shared/table'
import { Check, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Field, Input } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { cn } from '@/lib/utils'
import { useAuth } from '@/stores/auth'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'

/**
 * Novo personagem (B17): pick one of the sheets the Mestre published at this
 * mesa and give the character a name. One character per sheet at each mesa.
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
  const taken = new Set(mine.map((c) => c.templateId))
  const free = sheets.filter((s) => !taken.has(s.template.id))
  const [picked, setPicked] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const chosen =
    picked && free.some((s) => s.template.id === picked) ? picked : (free[0]?.template.id ?? null)

  const start = async () => {
    if (!chosen || !name.trim()) return
    setBusy(true)
    try {
      const created = await sheetApi.createCharacter(table.channelId, chosen, name.trim())
      const store = useSheets.getState()
      store.setCharacter(created)
      void store.loadTableCharacters(table.channelId)
      onClose()
      setName('')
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
          title={mine.length ? 'Novo personagem' : 'Criar ficha'}
          description={`${table.name} · com qual ficha você quer jogar?`}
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
                  const used = taken.has(s.template.id)
                  const on = chosen === s.template.id
                  return (
                    <button
                      key={s.template.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={used}
                      onClick={() => setPicked(s.template.id)}
                      className={cn(
                        'border-border flex items-center gap-3 rounded-xl border p-3 text-left disabled:opacity-50',
                        on ? 'border-accent bg-accent/10' : 'enabled:hover:bg-surface-2',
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
                          {used
                            ? 'Você já tem um personagem com esta ficha aqui.'
                            : `Folha de ${s.template.layout.pages} ${s.template.layout.pages === 1 ? 'página' : 'páginas'} · as rolagens e os cálculos já funcionam`}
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
            <p className="text-muted text-xs">
              {mine.length
                ? `Seus personagens aqui: ${mine.map((c) => c.name).join(', ')}.`
                : 'Seus personagens aqui: nenhum ainda. Este vai ser o primeiro.'}{' '}
              Quando terminar, envie a ficha para o Mestre aprovar.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !chosen || !name.trim()}>
                {busy && <Loader2 className="animate-spin" />} Começar personagem
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  )
}
