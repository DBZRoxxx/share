import type { PortalSummary } from '@share/shared/portal'
import { BUILTIN_SHEETS } from '@share/shared/sheets'
import {
  TABLE_NAME_MAX,
  TABLE_SYSTEM_IDS,
  TABLE_SYSTEMS,
  tableNameSchema,
  type TableSystem,
} from '@share/shared/table'
import { Check, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Field, Input } from '@/components/ui/primitives'
import { sheetApi } from '@/lib/sheet-api'
import { tableApi } from '@/lib/table-api'
import { cn } from '@/lib/utils'
import { usePortalUi } from '@/portal/portal-ui'
import { useNav } from '@/stores/nav'
import { usePortals } from '@/stores/portals'
import { useTables } from '@/stores/tables'

/** "Nova mesa": a name and the systems played there. The creator is its Mestre. */
export function NewTableDialog({ portal }: { portal: PortalSummary }) {
  const open = usePortalUi((s) => s.newTableOpen)
  const close = () => usePortalUi.getState().set({ newTableOpen: false })
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      {open && (
        <DialogContent
          title="Nova mesa"
          description="Você será o Mestre e Admin desta mesa."
          className="w-[min(520px,calc(100vw-2rem))]"
        >
          <NewTableForm portal={portal} onDone={close} />
        </DialogContent>
      )}
    </Dialog>
  )
}

function NewTableForm({ portal, onDone }: { portal: PortalSummary; onDone: () => void }) {
  const [name, setName] = useState('')
  const [systems, setSystems] = useState<TableSystem[]>([])
  const [busy, setBusy] = useState(false)
  const parsed = tableNameSchema.safeParse(name)
  const error = name && !parsed.success ? parsed.error.issues[0]?.message : null

  const toggle = (id: TableSystem) =>
    setSystems((list) => (list.includes(id) ? list.filter((s) => s !== id) : [...list, id]))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!parsed.success || !systems.length) return
    setBusy(true)
    try {
      const detail = await tableApi.create(portal.id, { name: parsed.data, systems })
      useTables.getState().set(detail)
      await usePortals.getState().refreshPortal(portal.id)
      onDone()
      useNav.getState().openPortal(portal.id, detail.channelId)
      if (systems.includes('custom')) void offerSheetEditor(detail.channelId)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não deu para criar a mesa.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5 px-6 pb-6">
      <Field
        label="Nome da mesa"
        hint={
          <span className={cn(error && 'text-danger')}>
            {error ?? `${Array.from(name).length}/${TABLE_NAME_MAX}`}
          </span>
        }
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Sextas Sombrias"
          autoFocus
        />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Sistemas</legend>
        <p className="text-muted -mt-1 mb-1 text-xs">
          Escolha um ou os dois. O primeiro escolhido define as rolagens rápidas da mesa.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {TABLE_SYSTEM_IDS.map((id) => {
            const index = systems.indexOf(id)
            const on = index >= 0
            return (
              <button
                key={id}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(id)}
                className={cn(
                  'border-border flex items-start gap-2.5 rounded-xl border p-3 text-left text-sm transition-colors',
                  on ? 'border-accent bg-accent/10' : 'hover:bg-surface-2',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold',
                    on ? 'border-accent bg-accent text-accent-fg' : 'border-border',
                  )}
                >
                  {on ? index === 0 ? <Check className="size-3.5" /> : index + 1 : null}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-2 font-medium">
                    {TABLE_SYSTEMS[id].name}
                    {index === 0 && systems.length > 1 && (
                      <span className="text-accent text-[10px] font-semibold">PRINCIPAL</span>
                    )}
                  </span>
                  <span className="text-muted text-xs">{TABLE_SYSTEMS[id].blurb}</span>
                </span>
              </button>
            )
          })}
        </div>
      </fieldset>
      <Button type="submit" variant="primary" disabled={!parsed.success || !systems.length || busy}>
        {busy && <Loader2 className="animate-spin" />} Abrir a mesa
      </Button>
    </form>
  )
}

/** A "Sistema próprio" mesa starts with a blank sheet: offer to build it now. */
async function offerSheetEditor(channelId: string) {
  const sheets = await sheetApi.tableSheets(channelId).catch(() => null)
  const blank = sheets?.sheets.find((s) => !(s.template.system in BUILTIN_SHEETS))
  if (!blank) return
  toast('Monte a ficha do seu sistema', {
    description: 'Ela fica em rascunho até você publicar; aí os jogadores criam os personagens.',
    duration: 15_000,
    action: {
      label: 'Montar a ficha',
      onClick: () => useNav.getState().openSheetEditor(blank.template.id, channelId),
    },
  })
}
