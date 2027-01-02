import type { TableItem } from '@share/shared/items'
import { isInventory, type CharacterSummary } from '@share/shared/sheet'
import type { TableDetail } from '@share/shared/table'
import { Loader2, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { itemApi } from '@/lib/item-api'
import { cn } from '@/lib/utils'
import { NameAvatar } from '@/room/media-tile'
import { groupSheets } from '@/sheets/sheet-list'
import { useSheets, useTableCharacters, useTableSheets } from '@/stores/sheets'
import { MestreItemForm } from './item-form'
import { ItemList, QuantityInput } from './item-list'

/** Gives an item and says so. False when it did not work (the Mestre is told). */
async function give(
  character: { id: string; name: string },
  item: TableItem,
  quantity: number,
  field?: string,
): Promise<boolean> {
  try {
    useSheets
      .getState()
      .setCharacter(await itemApi.give(character.id, { itemId: item.id, quantity, field }))
    toast(`${character.name} recebeu ${item.name}${quantity > 1 ? ` (${quantity})` : ''}.`)
    return true
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não deu para dar o item.')
    return false
  }
}

/** From an inventory on a sheet: the Mestre picks one of their items to put in it. */
export function PickItemDialog({
  channelId,
  character,
  field,
  counted,
  onClose,
}: {
  channelId: string
  character: { id: string; name: string }
  /** The inventory's key. */
  field: string
  /** The inventory has a quantity column. */
  counted: boolean
  onClose: () => void
}) {
  const [picked, setPicked] = useState<TableItem | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(false)
  const add = async () => {
    if (!picked) return
    setBusy(true)
    const done = await give(character, picked, counted ? quantity : 1, field)
    setBusy(false)
    if (done) onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Adicionar item"
        description={`Vai para o inventário de ${character.name}.`}
        className="h-[min(620px,calc(100vh-4rem))] w-[min(520px,calc(100vw-2rem))]"
      >
        <ItemList
          channelId={channelId}
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus /> Novo item
            </Button>
          }
        >
          {(item, body) => (
            <button
              type="button"
              aria-pressed={picked?.id === item.id}
              onClick={() => setPicked(item)}
              onDoubleClick={() => void add()}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border px-2 py-2 text-left',
                picked?.id === item.id
                  ? 'border-accent bg-accent/10'
                  : 'hover:bg-surface-2 border-transparent',
              )}
            >
              {body}
            </button>
          )}
        </ItemList>
        <footer className="border-border flex items-center justify-end gap-3 border-t px-6 py-4">
          {counted && <QuantityInput value={quantity} onChange={setQuantity} />}
          <Button
            variant="primary"
            className="ml-auto"
            disabled={!picked || busy || (counted && !quantity)}
            onClick={() => void add()}
          >
            {busy && <Loader2 className="animate-spin" />} Adicionar
          </Button>
        </footer>
        {creating && (
          <MestreItemForm
            channelId={channelId}
            item={null}
            onSaved={setPicked}
            onClose={() => setCreating(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** From the Mestre's items: who gets this one. */
export function GiveToDialog({
  table,
  item,
  onClose,
}: {
  table: TableDetail
  item: TableItem
  onClose: () => void
}) {
  const channelId = table.channelId
  const characters = useTableCharacters(channelId)
  const sheets = useTableSheets(channelId)
  const [quantity, setQuantity] = useState(1)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    const { loadTableCharacters, loadTableSheets } = useSheets.getState()
    void loadTableCharacters(channelId)
    void loadTableSheets(channelId)
  }, [channelId])
  const groups = groupSheets(characters, table.members)
  /** A sheet changed since it was published may still have an inventory in play: the server tells. */
  const without = (c: CharacterSummary) => {
    const sheet = sheets.find((s) => s.template.id === c.templateId)
    return (
      !!sheet &&
      sheet.publishedVersion === sheet.template.version &&
      !sheet.template.layout.fields.some(isInventory)
    )
  }
  const row = (c: CharacterSummary) => {
    const none = without(c)
    return (
      <li key={c.id}>
        <button
          type="button"
          disabled={none || !!busy || !quantity}
          onClick={async () => {
            setBusy(c.id)
            const done = await give(c, item, quantity)
            setBusy(null)
            if (done) onClose()
          }}
          className="enabled:hover:bg-surface-2 flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left disabled:opacity-50"
        >
          <NameAvatar seed={c.id} name={c.name} size="sm" src={c.portraitUrl} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{c.name}</span>
            <span className="text-muted block truncate text-xs">
              {none ? `A ficha ${c.templateName} não tem inventário` : c.ownerName}
            </span>
          </span>
          {busy === c.id && <Loader2 className="size-4 animate-spin" />}
        </button>
      </li>
    )
  }
  const players = groups.players.flatMap((p) => p.characters)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={`Dar ${item.name} para…`}
        description="Uma cópia vai para o inventário do personagem. O jogador pode mudar e tirar."
        className="w-[min(440px,calc(100vw-2rem))]"
      >
        <div className="px-6 pb-3">
          <QuantityInput value={quantity} onChange={setQuantity} />
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 pb-5">
          {players.length > 0 && <ul aria-label="Jogadores">{players.map(row)}</ul>}
          {groups.mestre.length > 0 && (
            <section>
              <h3 className="text-muted px-2 text-xs font-semibold">Suas fichas</h3>
              <ul>{groups.mestre.map(row)}</ul>
            </section>
          )}
          {!characters.length && (
            <p className="text-muted px-2 text-sm">A mesa ainda não tem personagens.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
